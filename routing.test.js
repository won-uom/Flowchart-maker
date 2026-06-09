const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync("code.js", "utf8");
const context = {
  __html__: "",
  console,
  figma: {
    editorType: "figma",
    showUI() {},
    ui: {
      postMessage() {},
      onmessage: null
    }
  }
};

vm.createContext(context);
vm.runInContext(
  source + `
    this.routingApi = {
      parseFlow,
      layoutFlow,
      buildRoutingContext,
      connectorPoints,
      getEdgeLabelPlacement,
      segmentHitsNode,
      shouldUseNativeConnectors
    };
  `,
  context
);

const api = context.routingApi;
const options = { gapX: 110, gapY: 70, roundValues: true };

assert.equal(
  api.shouldUseNativeConnectors("auto", "figjam"),
  true,
  "FigJam auto mode should keep native node-attached connectors"
);
assert.equal(
  api.shouldUseNativeConnectors("auto", "figma"),
  false,
  "Figma auto mode should use the vector fallback"
);
assert.equal(
  api.shouldUseNativeConnectors("vector", "figjam"),
  false,
  "explicit vector mode should remain available in FigJam"
);

function prepare(code) {
  const flow = api.parseFlow(code, "");
  api.layoutFlow(flow, options);
  flow.nodeById = {};
  flow.nodes.forEach((node) => {
    flow.nodeById[node.id] = node;
  });
  return flow;
}

{
  const flow = prepare(`
flowchart LR
A["공지 확인 필요"] --> B["최근 공지 3건 확인"]
B --> C["완료"]
`);
  const routing = api.buildRoutingContext(flow);
  const first = api.connectorPoints(flow.edges[0], flow.nodeById, routing);
  assert.equal(first.length, 2, "an unobstructed main flow should remain straight");
  assert.equal(first[0].y, first[1].y, "straight main flow should share one y coordinate");
}

{
  const flow = prepare(`
flowchart LR
R["부모"]
P1["첫 번째 부모"]
P2["두 번째 부모"]
A1["첫 번째 자식"]
A2["두 번째 자식"]
L1["긴 분기 1"]
L2["긴 분기 2"]
B1["다음 부모의 자식"]
R --> P1
R --> P2
P1 --> A1
P1 --> A2
A1 --> L1
A1 --> L2
P2 --> B1
`);
  const byId = flow.nodeById;
  const firstBranchBottom = Math.max(
    byId.P1.y + byId.P1.height,
    byId.A1.y + byId.A1.height,
    byId.A2.y + byId.A2.height,
    byId.L1.y + byId.L1.height,
    byId.L2.y + byId.L2.height
  );
  assert.ok(
    byId.P2.y >= firstBranchBottom + options.gapY,
    "the next parent branch should start below the previous parent's full subtree"
  );
  assert.equal(
    byId.R.y + byId.R.height / 2,
    byId.P1.y + byId.P1.height / 2,
    "the primary child should stay on the parent's main horizontal flow"
  );
}

{
  const flow = prepare(`
flowchart LR
A{"분기"}
A -->|main| B["주 흐름"]
A -->|other| D["보조 흐름"]
B --> C["병합"]
D -->|merge| C
C -.->|retry| A
`);
  const routing = api.buildRoutingContext(flow);
  const routes = flow.edges.map((edge) => ({
    edge,
    points: api.connectorPoints(edge, flow.nodeById, routing)
  }));

  assert.notDeepEqual(
    routes[0].points,
    routes[1].points,
    "branches from the same node should use distinct ports or lanes"
  );

  routes.forEach(({ edge, points }) => {
    for (let index = 1; index < points.length; index += 1) {
      flow.nodes.forEach((node) => {
        if (node.id === edge.from || node.id === edge.to) return;
        assert.equal(
          api.segmentHitsNode(points[index - 1], points[index], node, 10),
          false,
          `${edge.from}->${edge.to} should not cross ${node.id}`
        );
      });
    }
  });

  const labels = routes
    .filter(({ edge }) => edge.label)
    .map(({ edge, points }) => api.getEdgeLabelPlacement(edge.label, points, routing).box);
  for (let i = 0; i < labels.length; i += 1) {
    for (let j = i + 1; j < labels.length; j += 1) {
      const a = labels[i];
      const b = labels[j];
      const overlap = a.x < b.x + b.width && a.x + a.width > b.x &&
        a.y < b.y + b.height && a.y + a.height > b.y;
      assert.equal(overlap, false, "edge caption backgrounds should not overlap");
    }
  }
}

{
  const flow = prepare(`
flowchart LR
A --> B
B --> C
C --> A
`);
  const maxRank = Math.max(...flow.nodes.map((node) => node.rank));
  assert.ok(maxRank < flow.nodes.length, "cycles should not inflate ranks indefinitely");
  assert.ok(flow.edges.some((edge) => edge.feedback), "a cycle should produce a feedback edge");
}

console.log("routing tests passed");
