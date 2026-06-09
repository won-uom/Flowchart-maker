figma.showUI(__html__, { width: 520, height: 680 });
figma.ui.postMessage({ type: "editor-type", editorType: figma.editorType });

var loadedFonts = {};

var COLORS = {
  blue: { r: 0.27, g: 0.48, b: 0.95 },
  blueSoft: { r: 0.93, g: 0.96, b: 1 },
  blueLine: { r: 0.24, g: 0.41, b: 0.74 },
  gray: { r: 0.58, g: 0.61, b: 0.68 },
  graySoft: { r: 0.94, g: 0.95, b: 0.97 },
  text: { r: 0.03, g: 0.06, b: 0.12 },
  white: { r: 1, g: 1, b: 1 },
  red: { r: 0.88, g: 0.08, b: 0.16 },
  redSoft: { r: 1, g: 0.94, b: 0.95 },
  yellowSoft: { r: 1, g: 0.98, b: 0.86 }
};

function solid(color, opacity) {
  return { type: "SOLID", color: color, opacity: opacity == null ? 1 : opacity };
}

function roundValue(value, options) {
  var number = Number(value) || 0;
  return options.roundValues ? Math.round(number) : number;
}

function escapeXml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function loadFont(style) {
  var font = { family: "Inter", style: style || "Regular" };
  var key = font.family + "/" + font.style;
  if (!loadedFonts[key]) {
    try {
      await figma.loadFontAsync(font);
      loadedFonts[key] = true;
    } catch (error) {
      font = { family: "Inter", style: "Regular" };
      key = font.family + "/" + font.style;
      if (!loadedFonts[key]) {
        await figma.loadFontAsync(font);
        loadedFonts[key] = true;
      }
    }
  }
  return font;
}

function normalizeLabel(label) {
  return String(label || "")
    .replace(/\\n/g, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .trim();
}

function extractScreenCode(label) {
  var text = normalizeLabel(label);
  var match = text.match(/\[([A-Za-z]{1,6}\d{0,4}-S\d{1,4}|F\d{2,4}-S\d{1,4})\]/);
  if (!match) return { label: text, screenCode: "" };
  return {
    label: text.replace(match[0], "").replace(/\s+$/g, "").trim(),
    screenCode: match[1]
  };
}

function parseScreenMaps(code, extra) {
  var map = {};
  function scan(text) {
    String(text || "").split("\n").forEach(function (line) {
      var trimmed = line.trim();
      var match = trimmed.match(/^@?([A-Za-z]{1,6}\d{0,4}-S\d{1,4}|F\d{2,4}-S\d{1,4})\s*=\s*(https?:\/\/\S+)$/);
      if (match) map[match[1]] = match[2];
    });
  }
  scan(code);
  scan(extra);
  return map;
}

function getNodeId(segment) {
  var match = String(segment || "").trim().match(/^([A-Za-z0-9_-]+)/);
  return match ? match[1] : "";
}

function getLabelFromSegment(segment) {
  var text = String(segment || "").trim();
  var quoted = text.match(/["']([^"']+)["']/);
  if (quoted) return normalizeLabel(quoted[1]);

  var bracket = text.match(/[\[\(\{]+([^"'\]\)\}]+)[\]\)\}]+/);
  if (bracket) return normalizeLabel(bracket[1]);
  return "";
}

function getTypeFromSegment(segment) {
  var text = String(segment || "");
  if (/\{\s*["']?/.test(text)) return "decision";
  if (/\(\s*\[|\[\s*\(|\(\s*["']/.test(text)) return "terminator";
  return "process";
}

function ensureNode(nodes, order, segment) {
  var id = getNodeId(segment);
  if (!id) return null;

  if (!nodes[id]) {
    nodes[id] = {
      id: id,
      type: "process",
      label: id,
      screenCode: "",
      rank: 0,
      order: order.length
    };
    order.push(id);
  }

  var label = getLabelFromSegment(segment);
  if (label) {
    var extracted = extractScreenCode(label);
    nodes[id].label = extracted.label || label;
    nodes[id].screenCode = extracted.screenCode;
    nodes[id].type = getTypeFromSegment(segment);
  }

  return nodes[id];
}

function parseFlow(code, extraMap) {
  var nodes = {};
  var order = [];
  var edges = [];
  var title = "Flowchart";
  var desc = "";
  var lines = String(code || "").split("\n");

  lines.forEach(function (raw) {
    var line = raw.trim();
    if (!line || line.indexOf("%%") === 0) return;
    if (/^flowchart\s+/i.test(line) || /^graph\s+/i.test(line)) return;
    if (/^title\s*:/i.test(line)) {
      title = line.replace(/^title\s*:/i, "").trim() || title;
      return;
    }
    if (/^desc\s*:/i.test(line)) {
      desc = line.replace(/^desc\s*:/i, "").trim();
      return;
    }
    if (/^@?[A-Za-z]{1,6}\d{0,4}-S\d{1,4}\s*=/.test(line) || /^@?F\d{2,4}-S\d{1,4}\s*=/.test(line)) return;

    var edgeMatch = line.match(/^(.+?)\s*(-\.->|-->|---|==>)\s*(.+)$/);
    if (edgeMatch) {
      var fromNode = ensureNode(nodes, order, edgeMatch[1]);
      var operator = edgeMatch[2];
      var rest = edgeMatch[3].trim();
      var label = "";
      var labelMatch = rest.match(/^\|([^|]+)\|\s*(.+)$/);
      if (labelMatch) {
        label = normalizeLabel(labelMatch[1]);
        rest = labelMatch[2].trim();
      }
      var toNode = ensureNode(nodes, order, rest);
      if (fromNode && toNode) {
        edges.push({
          from: fromNode.id,
          to: toNode.id,
          label: label,
          dashed: operator === "-.->",
          order: edges.length
        });
      }
      return;
    }

    ensureNode(nodes, order, line);
  });

  var screenMap = parseScreenMaps(code, extraMap);
  order.forEach(function (id) {
    var node = nodes[id];
    if (node.screenCode) node.screenUrl = screenMap[node.screenCode] || "";
  });

  return {
    title: title,
    desc: desc,
    nodes: order.map(function (id) { return nodes[id]; }),
    edges: edges,
    screenMap: screenMap
  };
}

function assignRanks(flow) {
  var nodeById = {};
  var incoming = {};
  flow.nodes.forEach(function (node) {
    node.rank = 0;
    nodeById[node.id] = node;
    incoming[node.id] = 0;
  });

  flow.edges.forEach(function (edge) {
    if (!edge.dashed && incoming[edge.to] != null) incoming[edge.to] += 1;
  });

  flow.nodes.forEach(function (node) {
    if (incoming[node.id] === 0) node.rank = 0;
  });

  for (var pass = 0; pass < flow.nodes.length + 4; pass += 1) {
    flow.edges.forEach(function (edge) {
      var from = nodeById[edge.from];
      var to = nodeById[edge.to];
      if (!from || !to || edge.dashed) return;
      if (to.rank <= from.rank) to.rank = from.rank + 1;
    });
  }
}

function measureNode(node) {
  var lines = normalizeLabel(node.label).split("\n");
  var maxChars = 0;
  lines.forEach(function (line) {
    if (line.length > maxChars) maxChars = line.length;
  });

  var width = Math.max(128, Math.min(260, maxChars * 11 + 44));
  var height = Math.max(56, lines.length * 20 + 30);

  if (node.type === "terminator") {
    width = Math.max(126, Math.min(250, maxChars * 11 + 50));
    height = Math.max(48, lines.length * 20 + 28);
  }
  if (node.type === "decision") {
    // Fixed size: text adapts (font reduction + wrapping) inside the diamond
    node.width = 130;
    node.height = 88;
    return;
  }

  node.width = width;
  node.height = height;
}

function layoutFlow(flow, options) {
  assignRanks(flow);
  flow.nodes.forEach(measureNode);

  var ranks = {};
  flow.nodes.forEach(function (node) {
    if (!ranks[node.rank]) ranks[node.rank] = [];
    ranks[node.rank].push(node);
  });

  Object.keys(ranks).forEach(function (rank) {
    ranks[rank].sort(function (a, b) { return a.order - b.order; });
  });

  var gapX = Number(options.gapX) || 110;
  var gapY = Number(options.gapY) || 70;
  var marginX = 80;
  var marginY = 112;
  var rankKeys = Object.keys(ranks).map(Number).sort(function (a, b) { return a - b; });
  var rankX = {};
  var cursorX = marginX;

  rankKeys.forEach(function (rank) {
    var maxW = 0;
    ranks[rank].forEach(function (node) {
      if (node.width > maxW) maxW = node.width;
    });
    rankX[rank] = cursorX;
    cursorX += maxW + gapX;
  });

  var maxHeight = 0;
  rankKeys.forEach(function (rank) {
    var column = ranks[rank];
    var totalH = column.reduce(function (sum, node) { return sum + node.height; }, 0) + Math.max(0, column.length - 1) * gapY;
    if (totalH > maxHeight) maxHeight = totalH;
  });

  rankKeys.forEach(function (rank) {
    var column = ranks[rank];
    var totalH = column.reduce(function (sum, node) { return sum + node.height; }, 0) + Math.max(0, column.length - 1) * gapY;
    var y = marginY + Math.max(0, (maxHeight - totalH) / 2);
    column.forEach(function (node) {
      node.x = rankX[rank];
      node.y = y;
      y += node.height + gapY;
    });
  });

  var width = Math.max(900, cursorX + marginX);
  var height = Math.max(520, marginY + maxHeight + marginY);
  return { width: width, height: height };
}

function applyRoundingToFlow(flow, size, options) {
  if (!options.roundValues) return size;
  flow.nodes.forEach(function (node) {
    node.x = Math.round(node.x);
    node.y = Math.round(node.y);
    node.width = Math.round(node.width);
    node.height = Math.round(node.height);
  });
  return { width: Math.round(size.width), height: Math.round(size.height) };
}

async function createTextNode(characters, size, weight, color) {
  var text = figma.createText();
  text.fontName = await loadFont(weight || "Regular");
  text.fontSize = size || 13;
  text.textAutoResize = "WIDTH_AND_HEIGHT";
  text.characters = characters || "";
  text.fills = [solid(color || COLORS.text)];
  text.textAlignHorizontal = "CENTER";
  text.textAlignVertical = "CENTER";
  return text;
}

function setHyperlink(node, url) {
  if (!url) return;
  try {
    node.hyperlink = { type: "URL", value: url };
  } catch (error) {
    try {
      if (node.type === "TEXT" && node.setRangeHyperlink) {
        node.setRangeHyperlink(0, node.characters.length, { type: "URL", value: url });
      }
    } catch (ignore) {}
  }
}

async function createScreenPill(code, url) {
  var pill = figma.createFrame();
  pill.name = "screen-code." + code;
  pill.layoutMode = "HORIZONTAL";
  pill.primaryAxisSizingMode = "AUTO";
  pill.counterAxisSizingMode = "AUTO";
  pill.primaryAxisAlignItems = "CENTER";
  pill.counterAxisAlignItems = "CENTER";
  pill.paddingLeft = 8;
  pill.paddingRight = 8;
  pill.paddingTop = 3;
  pill.paddingBottom = 3;
  pill.cornerRadius = 8;
  pill.fills = [solid(COLORS.blue)];
  pill.strokes = [];

  var text = await createTextNode(code, 10, "Semi Bold", COLORS.white);
  pill.appendChild(text);
  setHyperlink(pill, url);
  setHyperlink(text, url);
  return pill;
}

// Creates a text node sized to fit inside a diamond.
// Tries font sizes 13 → 11 → 10 → 9, wrapping at the diamond's usable width.
async function createDecisionLabel(label, nodeWidth, nodeHeight) {
  var maxW = Math.round(nodeWidth * 0.56);   // usable width inside the rhombus
  var maxH = Math.round(nodeHeight * 0.50);  // usable height inside the rhombus
  var fontSizes = [13, 11, 10, 9];
  var result = null;

  for (var i = 0; i < fontSizes.length; i++) {
    if (result) result.remove();
    var t = figma.createText();
    t.fontName = await loadFont("Medium");
    t.fontSize = fontSizes[i];
    t.textAlignHorizontal = "CENTER";
    t.textAlignVertical = "CENTER";
    t.fills = [solid(COLORS.text)];
    // Fix width so long labels wrap; height auto-adjusts
    t.textAutoResize = "HEIGHT";
    t.resize(maxW, 24);
    t.characters = normalizeLabel(label);
    result = t;
    if (t.height <= maxH) break;
  }
  return result;
}

async function createNodeFrame(node, options) {
  var frame = figma.createFrame();
  frame.name = node.id + "." + node.type;
  frame.x = roundValue(node.x, options);
  frame.y = roundValue(node.y, options);
  frame.resize(roundValue(node.width, options), roundValue(node.height, options));
  frame.layoutMode = "VERTICAL";
  frame.primaryAxisSizingMode = "FIXED";
  frame.counterAxisSizingMode = "FIXED";
  frame.primaryAxisAlignItems = "CENTER";
  frame.counterAxisAlignItems = "CENTER";
  frame.itemSpacing = 0;
  frame.paddingLeft = 14;
  frame.paddingRight = 14;
  frame.paddingTop = 10;
  frame.paddingBottom = 10;
  frame.clipsContent = false;

  if (node.type === "terminator") {
    frame.cornerRadius = roundValue(Math.max(24, node.height / 2), options);
    frame.fills = [solid(COLORS.blueSoft)];
    frame.strokes = [solid(COLORS.blueLine)];
    frame.strokeWeight = 1.5;
  } else if (node.type === "decision") {
    frame.cornerRadius = 0;
    frame.fills = [];
    frame.strokes = [];
  } else {
    frame.cornerRadius = 0;
    frame.fills = [solid(COLORS.blueSoft)];
    frame.strokes = [solid(COLORS.blue)];
    frame.strokeWeight = 1.5;
  }

  if (node.type === "decision") {
    var diamondSvg = diamondSvgText(
      roundValue(node.width - 8, options),
      roundValue(node.height - 8, options)
    );
    var diamond = figma.createNodeFromSvg(diamondSvg);
    diamond.name = "diamond-background";
    frame.appendChild(diamond);
    if ("layoutPositioning" in diamond) diamond.layoutPositioning = "ABSOLUTE";
    diamond.x = 4;
    diamond.y = 4;
  }

  var label;
  if (node.type === "decision") {
    // Auto-fitting text: shrinks font and wraps to stay inside the diamond
    label = await createDecisionLabel(node.label, node.width, node.height);
  } else {
    label = await createTextNode(normalizeLabel(node.label), 13, "Medium", COLORS.text);
  }
  label.name = node.id + "_text";
  frame.appendChild(label);
  return frame;
}

function diamondSvgText(width, height) {
  var w = Math.max(80, width);
  var h = Math.max(72, height);
  var points = [
    [w / 2, 1],
    [w - 1, h / 2],
    [w / 2, h - 1],
    [1, h / 2]
  ].map(function (p) { return p[0] + "," + p[1]; }).join(" ");
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' +
    '<polygon points="' + points + '" fill="#FFFCE0" stroke="#4361EE" stroke-width="1.5"/>' +
    '</svg>';
}

function getAnchor(node, toward) {
  var cx = node.x + node.width / 2;
  var cy = node.y + node.height / 2;
  var dx = toward.x - cx;
  var dy = toward.y - cy;
  var horizontal = Math.abs(dx) >= Math.abs(dy);

  if (node.type === "decision") {
    if (horizontal && dx >= 0) return { x: node.x + node.width, y: cy };
    if (horizontal && dx < 0) return { x: node.x, y: cy };
    if (!horizontal && dy >= 0) return { x: cx, y: node.y + node.height };
    return { x: cx, y: node.y };
  }

  if (horizontal && dx >= 0) return { x: node.x + node.width, y: cy };
  if (horizontal && dx < 0) return { x: node.x, y: cy };
  if (!horizontal && dy >= 0) return { x: cx, y: node.y + node.height };
  return { x: cx, y: node.y };
}

function connectorPoints(from, to) {
  var toCenter = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
  var fromCenter = { x: from.x + from.width / 2, y: from.y + from.height / 2 };

  // Backwards connection: route below both nodes
  if (from.rank != null && to.rank != null && from.rank > to.rank) {
    var srcPt = { x: fromCenter.x, y: from.y + from.height };
    var dstPt = { x: toCenter.x, y: to.y + to.height };
    var bypassY = Math.max(srcPt.y, dstPt.y) + 56;
    return [srcPt, { x: srcPt.x, y: bypassY }, { x: dstPt.x, y: bypassY }, dstPt];
  }

  var start = getAnchor(from, toCenter);
  var end = getAnchor(to, fromCenter);

  // Same row (≤16 px Y diff): straight horizontal line — no unnecessary bend
  if (Math.abs(start.y - end.y) <= 16) return [start, end];
  // Same column (≤16 px X diff): straight vertical line
  if (Math.abs(start.x - end.x) <= 16) return [start, end];

  // LR forward connection: exit with a short stub (not midpoint).
  // All branches from the same source node exit at the same X, so using a
  // fixed short stub keeps the overlapping segment minimal and the elbow
  // predictably close to the source — avoiding long crossing segments.
  if (start.x < end.x) {
    var stubX = start.x + Math.min(36, Math.round((end.x - start.x) * 0.25));
    return [start, { x: stubX, y: start.y }, { x: stubX, y: end.y }, end];
  }

  // TB layout or rightward-to-left: use midpoint elbow
  var midX = (start.x + end.x) / 2;
  return [start, { x: midX, y: start.y }, { x: midX, y: end.y }, end];
}

function lineSvg(points, dashed) {
  var pad = 18;
  var minX = Math.min.apply(null, points.map(function (p) { return p.x; })) - pad;
  var minY = Math.min.apply(null, points.map(function (p) { return p.y; })) - pad;
  var maxX = Math.max.apply(null, points.map(function (p) { return p.x; })) + pad;
  var maxY = Math.max.apply(null, points.map(function (p) { return p.y; })) + pad;
  var w = Math.max(1, maxX - minX);
  var h = Math.max(1, maxY - minY);
  var local = points.map(function (p) { return { x: p.x - minX, y: p.y - minY }; });
  var path = "M " + local[0].x + " " + local[0].y;
  for (var i = 1; i < local.length; i += 1) path += " L " + local[i].x + " " + local[i].y;

  var last = local[local.length - 1];
  var prev = local[local.length - 2] || local[0];
  var angle = Math.atan2(last.y - prev.y, last.x - prev.x);
  var arrow = arrowPoints(last, angle, 9, 7);

  return {
    x: minX,
    y: minY,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' +
      '<path d="' + path + '" fill="none" stroke="#5A6C90" stroke-width="1.5" stroke-linecap="butt" stroke-linejoin="miter"' + (dashed ? ' stroke-dasharray="6 5"' : "") + '/>' +
      '<polygon points="' + arrow + '" fill="#5A6C90"/>' +
      '</svg>'
  };
}

function arrowPoints(end, angle, length, width) {
  var back = { x: end.x - Math.cos(angle) * length, y: end.y - Math.sin(angle) * length };
  var normal = { x: Math.cos(angle + Math.PI / 2), y: Math.sin(angle + Math.PI / 2) };
  var p1 = end.x + "," + end.y;
  var p2 = (back.x + normal.x * width / 2) + "," + (back.y + normal.y * width / 2);
  var p3 = (back.x - normal.x * width / 2) + "," + (back.y - normal.y * width / 2);
  return p1 + " " + p2 + " " + p3;
}

async function createEdgeLabel(label, x, y, root, options) {
  if (!label) return null;
  var pill = figma.createFrame();
  pill.name = "edge-label." + label;
  pill.layoutMode = "HORIZONTAL";
  pill.primaryAxisSizingMode = "AUTO";
  pill.counterAxisSizingMode = "AUTO";
  pill.primaryAxisAlignItems = "CENTER";
  pill.counterAxisAlignItems = "CENTER";
  pill.paddingLeft = 8;
  pill.paddingRight = 8;
  pill.paddingTop = 4;
  pill.paddingBottom = 4;
  pill.cornerRadius = 4;
  pill.fills = [solid(COLORS.gray, 0.78)];
  pill.strokes = [];
  var text = await createTextNode(label, 14, "Semi Bold", COLORS.white);
  pill.appendChild(text);
  root.appendChild(pill);
  pill.x = roundValue(x - pill.width / 2, options);
  pill.y = roundValue(y - pill.height / 2, options);
  return pill;
}

async function createVectorEdge(edge, nodesById, root, options) {
  var from = nodesById[edge.from];
  var to = nodesById[edge.to];
  if (!from || !to) return;
  var points = connectorPoints(from, to);
  var data = lineSvg(points, edge.dashed);
  var node = figma.createNodeFromSvg(data.svg);
  node.name = "arrow." + edge.from + "_to_" + edge.to;
  root.appendChild(node);
  node.x = roundValue(data.x, options);
  node.y = roundValue(data.y, options);
  // Place label near the midpoint of the longest (last horizontal) segment.
  // For stub routing [start, elbowA, elbowB, end], the longest segment is
  // elbowB→end; place label at its midpoint.
  var labelPt;
  if (points.length === 4) {
    labelPt = { x: (points[2].x + points[3].x) / 2, y: (points[2].y + points[3].y) / 2 };
  } else {
    labelPt = points[Math.floor(points.length / 2)];
  }
  await createEdgeLabel(edge.label, labelPt.x, labelPt.y - 12, root, options);
}

// Tries native connectors first (works in FigJam); falls back to vector SVG if unavailable.
async function createFigJamConnector(edge, nodesById, nodeFrames, root, options) {
  if (!figma.createConnector) {
    await createVectorEdge(edge, nodesById, root, options);
    return;
  }
  try {
    var fromNode = nodesById[edge.from];
    var toNode = nodesById[edge.to];
    // For backwards connections, anchor to bottom so FigJam routes below the flowchart
    var isBackward = fromNode && toNode && fromNode.rank > toNode.rank;
    var startMagnet = isBackward ? "BOTTOM" : "AUTO";
    var endMagnet = isBackward ? "BOTTOM" : "AUTO";

    var connector = figma.createConnector();
    connector.name = "connector." + edge.from + "_to_" + edge.to;
    connector.connectorLineType = "ELBOWED";
    if ("cornerRadius" in connector) connector.cornerRadius = 0;
    connector.connectorStart = { endpointNodeId: nodeFrames[edge.from].id, magnet: startMagnet };
    connector.connectorEnd = { endpointNodeId: nodeFrames[edge.to].id, magnet: endMagnet };
    connector.connectorEndStrokeCap = "ARROW_LINES";
    connector.strokes = [solid(COLORS.gray)];
    connector.strokeWeight = 1.5;
    if (edge.dashed) connector.dashPattern = [6, 5];
    if (edge.label && connector.text) {
      connector.text.characters = edge.label;
    }
  } catch (error) {
    await createVectorEdge(edge, nodesById, root, options);
  }
}

async function createHeader(flow, root) {
  var title = await createTextNode(flow.title, 24, "Bold", COLORS.text);
  title.name = "flow-title";
  title.textAlignHorizontal = "LEFT";
  root.appendChild(title);
  title.x = 28;
  title.y = 24;

  if (flow.desc) {
    var desc = await createTextNode(flow.desc, 12, "Regular", COLORS.gray);
    desc.name = "flow-desc";
    desc.textAlignHorizontal = "LEFT";
    root.appendChild(desc);
    desc.x = 28;
    desc.y = 58;
  }
}

async function createFlowchart(message) {
  var options = {
    gapX: message.gapX,
    gapY: message.gapY,
    direction: message.direction || "LR",
    lineMode: message.lineMode || "auto",
    roundValues: Boolean(message.roundValues),
    screenPills: Boolean(message.screenPills)
  };
  var flow = parseFlow(message.code, message.screenMap);
  if (!flow.nodes.length) throw new Error("생성할 노드가 없습니다. 플로우 코드를 확인해 주세요.");
  var size = layoutFlow(flow, options);
  size = applyRoundingToFlow(flow, size, options);

  var root = figma.createFrame();
  root.name = flow.title;
  root.resize(roundValue(size.width, options), roundValue(size.height, options));
  root.x = figma.viewport.center.x - root.width / 2;
  root.y = figma.viewport.center.y - root.height / 2;
  root.fills = [solid(COLORS.white)];
  root.clipsContent = false;

  await createHeader(flow, root);

  var nodesById = {};
  flow.nodes.forEach(function (node) { nodesById[node.id] = node; });

  // Create node frames
  var nodeFrames = {};
  for (var i = 0; i < flow.nodes.length; i += 1) {
    var chartNode = flow.nodes[i];
    var frame = await createNodeFrame(chartNode, options);
    root.appendChild(frame);
    nodeFrames[chartNode.id] = frame;
  }

  // Create screen code badges — positioned half-overlapping the top edge of each node
  if (options.screenPills) {
    for (var j = 0; j < flow.nodes.length; j += 1) {
      var cn = flow.nodes[j];
      if (cn.screenCode) {
        var nf = nodeFrames[cn.id];
        var pill = await createScreenPill(cn.screenCode, cn.screenUrl);
        root.appendChild(pill);
        pill.x = roundValue(nf.x + 8, options);
        pill.y = roundValue(nf.y - Math.round(pill.height / 2), options);
      }
    }
  }

  // Create edges — prefer native connectors, fall back to vector SVG
  for (var e = 0; e < flow.edges.length; e += 1) {
    if (options.lineMode === "vector") {
      await createVectorEdge(flow.edges[e], nodesById, root, options);
    } else {
      // "auto" and "connector" both attempt native connectors first
      await createFigJamConnector(flow.edges[e], nodesById, nodeFrames, root, options);
    }
  }

  // Put vector arrows behind nodes; screen-code badges stay on top naturally
  root.children.forEach(function (child) {
    if (child.name.indexOf("arrow.") === 0) child.sendToBack();
  });

  figma.currentPage.appendChild(root);
  figma.currentPage.selection = [root];
  figma.viewport.scrollAndZoomIntoView([root]);
  figma.notify("플로우차트를 생성했습니다.");
}

figma.ui.onmessage = async function (message) {
  if (message.type === "cancel") {
    figma.closePlugin();
    return;
  }

  if (message.type !== "create-flowchart") return;

  try {
    await createFlowchart(message);
  } catch (error) {
    figma.notify("생성 실패: " + error.message, { error: true });
    figma.ui.postMessage({ type: "error", message: error.message });
  }
};
