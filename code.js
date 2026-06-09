figma.showUI(__html__, { width: 520, height: 680 });
figma.ui.postMessage({ type: "editor-type", editorType: figma.editorType });

var loadedFonts = {};

var COLORS = {
  blue: { r: 0.35, g: 0.51, b: 1 },
  blueSoft: { r: 0.91, g: 0.93, b: 1 },
  blueLine: { r: 0.35, g: 0.51, b: 1 },
  gray: { r: 0.58, g: 0.61, b: 0.68 },
  graySoft: { r: 0.96, g: 0.96, b: 0.97 },
  grayLine: { r: 0.75, g: 0.76, b: 0.79 },
  orange: { r: 1, g: 0.66, b: 0.32 },
  orangeSoft: { r: 1, g: 0.93, b: 0.84 },
  text: { r: 0.11, g: 0.11, b: 0.14 },
  white: { r: 1, g: 1, b: 1 },
  red: { r: 0.88, g: 0.08, b: 0.16 },
  redSoft: { r: 1, g: 0.94, b: 0.95 },
  yellowSoft: { r: 1, g: 0.98, b: 0.86 }
};

var NODE_STYLE = {
  process: { width: 180, height: 72, fontSize: 16, lineHeight: 22 },
  terminator: { width: 180, height: 72, fontSize: 16, lineHeight: 22 },
  decision: { width: 200, height: 120, fontSize: 16 },
  screenCode: { fontSize: 13 }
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
  var outgoing = {};
  var processed = {};
  flow.nodes.forEach(function (node) {
    node.rank = 0;
    nodeById[node.id] = node;
    incoming[node.id] = 0;
    outgoing[node.id] = [];
  });

  flow.edges.forEach(function (edge) {
    edge.feedback = false;
    if (edge.dashed || !nodeById[edge.from] || !nodeById[edge.to]) return;
    incoming[edge.to] += 1;
    outgoing[edge.from].push(edge);
  });

  var remaining = flow.nodes.length;
  while (remaining > 0) {
    var ready = flow.nodes.filter(function (node) {
      return !processed[node.id] && incoming[node.id] === 0;
    }).sort(function (a, b) { return a.order - b.order; });

    // A cycle has no zero-indegree node. Break it at the earliest declared
    // node and mark edges that return to processed nodes as feedback routes.
    if (!ready.length) {
      ready = flow.nodes.filter(function (node) {
        return !processed[node.id];
      }).sort(function (a, b) { return a.order - b.order; }).slice(0, 1);
    }

    ready.forEach(function (node) {
      if (processed[node.id]) return;
      processed[node.id] = true;
      remaining -= 1;
      outgoing[node.id].forEach(function (edge) {
        var to = nodeById[edge.to];
        if (processed[to.id]) {
          edge.feedback = true;
          return;
        }
        to.rank = Math.max(to.rank, node.rank + 1);
        incoming[to.id] = Math.max(0, incoming[to.id] - 1);
      });
    });
  }

  flow.edges.forEach(function (edge) {
    var from = nodeById[edge.from];
    var to = nodeById[edge.to];
    if (!from || !to) return;
    if (edge.dashed || to.rank <= from.rank) edge.feedback = true;
  });
}

function measureNode(node) {
  // Process and terminator nodes share one predictable size.
  var width = NODE_STYLE.process.width;
  var height = NODE_STYLE.process.height;

  if (node.type === "terminator") {
    width = NODE_STYLE.terminator.width;
    height = NODE_STYLE.terminator.height;
  }
  if (node.type === "decision") {
    node.width = NODE_STYLE.decision.width;
    node.height = NODE_STYLE.decision.height;
    return;
  }

  node.width = width;
  node.height = height;
}

function layoutSubtreeBands(flow, nodeById, gapY, marginY) {
  var incoming = {};
  var children = {};
  var metrics = {};
  flow.nodes.forEach(function (node) {
    incoming[node.id] = [];
    children[node.id] = [];
  });

  flow.edges.forEach(function (edge) {
    var from = nodeById[edge.from];
    var to = nodeById[edge.to];
    if (!from || !to || edge.feedback || from.rank >= to.rank) return;
    incoming[to.id].push(edge);
  });

  // A node with several incoming edges belongs to one primary parent for
  // layout purposes. Other incoming edges remain visible as merge lines.
  var owner = {};
  flow.nodes.forEach(function (node) {
    var candidates = incoming[node.id].sort(function (a, b) {
      var aDistance = node.rank - nodeById[a.from].rank;
      var bDistance = node.rank - nodeById[b.from].rank;
      return aDistance === bDistance ? a.order - b.order : aDistance - bDistance;
    });
    if (!candidates.length) return;
    var primary = candidates[0];
    owner[node.id] = primary.from;
    children[primary.from].push(primary);
  });

  Object.keys(children).forEach(function (id) {
    children[id].sort(function (a, b) { return a.order - b.order; });
  });

  function measureSubtree(node) {
    if (metrics[node.id]) return metrics[node.id];

    var childEdges = children[node.id];
    var placements = [];
    var rootCenter = node.height / 2;
    var minTop = 0;
    var maxBottom = node.height;
    var previousBottom = null;

    childEdges.forEach(function (edge, index) {
      var child = nodeById[edge.to];
      var childMetric = measureSubtree(child);
      var childTop = index === 0
        ? rootCenter - childMetric.rootCenter
        : previousBottom + gapY;
      placements.push({ id: child.id, top: childTop });
      minTop = Math.min(minTop, childTop);
      previousBottom = childTop + childMetric.height;
      maxBottom = Math.max(maxBottom, previousBottom);
    });

    var shift = minTop < 0 ? -minTop : 0;
    placements.forEach(function (placement) { placement.top += shift; });
    metrics[node.id] = {
      height: maxBottom + shift,
      rootCenter: rootCenter + shift,
      children: placements
    };
    return metrics[node.id];
  }

  function placeSubtree(node, top) {
    var metric = metrics[node.id];
    node.y = top + metric.rootCenter - node.height / 2;
    metric.children.forEach(function (placement) {
      placeSubtree(nodeById[placement.id], top + placement.top);
    });
  }

  var roots = flow.nodes.filter(function (node) {
    return !owner[node.id];
  }).sort(function (a, b) { return a.order - b.order; });

  var cursorY = marginY;
  roots.forEach(function (root) {
    var metric = measureSubtree(root);
    placeSubtree(root, cursorY);
    cursorY += metric.height + gapY;
  });

  return Math.max(marginY, cursorY - gapY);
}

function layoutFlow(flow, options) {
  assignRanks(flow);
  flow.nodes.forEach(measureNode);

  var ranks = {};
  var nodeById = {};
  flow.nodes.forEach(function (node) {
    nodeById[node.id] = node;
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

  flow.nodes.forEach(function (node) {
    node.x = rankX[node.rank];
  });
  var maxBottom = layoutSubtreeBands(flow, nodeById, gapY, marginY);

  var width = Math.max(900, cursorX + marginX);
  var height = Math.max(520, maxBottom + marginY);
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
  pill.paddingTop = 4;
  pill.paddingBottom = 4;
  pill.cornerRadius = 10;
  pill.fills = [solid(COLORS.blue)];
  pill.strokes = [];

  var text = await createTextNode(code, NODE_STYLE.screenCode.fontSize, "Semi Bold", COLORS.white);
  pill.appendChild(text);
  setHyperlink(pill, url);
  setHyperlink(text, url);
  return pill;
}

// Creates a 16px-first text node sized to fit inside a diamond.
async function createDecisionLabel(label, nodeWidth, nodeHeight) {
  var maxW = Math.round(nodeWidth * 0.58);
  var maxH = Math.round(nodeHeight * 0.54);
  var fontSizes = [NODE_STYLE.decision.fontSize, 15, 14, 13];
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

async function createProcessLabel(label, nodeWidth) {
  var text = figma.createText();
  text.fontName = await loadFont("Medium");
  text.fontSize = NODE_STYLE.process.fontSize;
  text.lineHeight = { value: NODE_STYLE.process.lineHeight, unit: "PIXELS" };
  text.textAlignHorizontal = "CENTER";
  text.textAlignVertical = "CENTER";
  text.fills = [solid(COLORS.text)];
  text.textAutoResize = "HEIGHT";
  text.resize(Math.max(80, nodeWidth - 28), 24);
  text.characters = normalizeLabel(label);
  return text;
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
    frame.cornerRadius = roundValue(node.height / 2, options);
    frame.fills = [solid(COLORS.graySoft)];
    frame.strokes = [solid(COLORS.grayLine)];
    frame.strokeWeight = 2;
    frame.paddingTop = 8;
    frame.paddingBottom = 8;
  } else if (node.type === "decision") {
    frame.cornerRadius = 0;
    frame.fills = [];
    frame.strokes = [];
  } else {
    frame.cornerRadius = 8;
    frame.fills = [solid(COLORS.blueSoft)];
    frame.strokes = [solid(COLORS.blue)];
    frame.strokeWeight = 2;
    frame.paddingTop = 8;
    frame.paddingBottom = 8;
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
  } else if (node.type === "process") {
    label = await createProcessLabel(node.label, node.width);
  } else {
    label = await createProcessLabel(node.label, node.width);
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
    '<polygon points="' + points + '" fill="#FFEFD6" stroke="#FFA852" stroke-width="2"/>' +
    '</svg>';
}

function nodeCenter(node) {
  return { x: node.x + node.width / 2, y: node.y + node.height / 2 };
}

function slotOffset(index, count, maxSpan) {
  if (count <= 1) return 0;
  var spacing = Math.min(18, maxSpan / Math.max(1, count - 1));
  return (index - (count - 1) / 2) * spacing;
}

function sideAnchor(node, side, offset) {
  var center = nodeCenter(node);
  var maxOffset = Math.max(0, node.height * 0.32);
  var dy = Math.max(-maxOffset, Math.min(maxOffset, offset || 0));
  var x = side === "RIGHT" ? node.x + node.width : node.x;

  if (node.type === "decision" && maxOffset > 0) {
    var inset = Math.abs(dy) / (node.height / 2) * (node.width / 2);
    x = side === "RIGHT"
      ? center.x + node.width / 2 - inset
      : center.x - node.width / 2 + inset;
  }
  return { x: x, y: center.y + dy };
}

function verticalAnchor(node, side, offset) {
  var center = nodeCenter(node);
  var maxOffset = Math.max(0, node.width * 0.32);
  var dx = Math.max(-maxOffset, Math.min(maxOffset, offset || 0));
  var y = side === "BOTTOM" ? node.y + node.height : node.y;
  if (node.type === "decision" && maxOffset > 0) {
    var inset = Math.abs(dx) / (node.width / 2) * (node.height / 2);
    y = side === "BOTTOM"
      ? center.y + node.height / 2 - inset
      : center.y - node.height / 2 + inset;
  }
  return {
    x: center.x + dx,
    y: y
  };
}

function buildRoutingContext(flow) {
  var outgoing = {};
  var incoming = {};
  var pairs = {};
  flow.nodes.forEach(function (node) {
    outgoing[node.id] = [];
    incoming[node.id] = [];
  });
  flow.edges.forEach(function (edge) {
    if (outgoing[edge.from]) outgoing[edge.from].push(edge);
    if (incoming[edge.to]) incoming[edge.to].push(edge);
    var pairKey = edge.from + "\u0000" + edge.to;
    if (!pairs[pairKey]) pairs[pairKey] = [];
    pairs[pairKey].push(edge);
  });

  Object.keys(outgoing).forEach(function (id) {
    var originY = nodeCenter(flow.nodeById[id]).y;
    outgoing[id].sort(function (a, b) {
      var ay = nodeCenter(flow.nodeById[a.to]).y;
      var by = nodeCenter(flow.nodeById[b.to]).y;
      var ad = Math.abs(ay - originY);
      var bd = Math.abs(by - originY);
      return ad === bd ? a.order - b.order : ad - bd;
    });
    var up = 0;
    var down = 0;
    outgoing[id].forEach(function (edge, index) {
      edge.outIndex = index;
      edge.outCount = outgoing[id].length;
      var targetY = nodeCenter(flow.nodeById[edge.to]).y;
      if (index === 0) {
        edge.outPortOffset = 0;
      } else if (targetY < originY) {
        up += 1;
        edge.outPortOffset = -up * 18;
      } else {
        down += 1;
        edge.outPortOffset = down * 18;
      }
    });
  });
  Object.keys(incoming).forEach(function (id) {
    var targetY = nodeCenter(flow.nodeById[id]).y;
    incoming[id].sort(function (a, b) {
      var ay = nodeCenter(flow.nodeById[a.from]).y;
      var by = nodeCenter(flow.nodeById[b.from]).y;
      var ad = Math.abs(ay - targetY);
      var bd = Math.abs(by - targetY);
      return ad === bd ? a.order - b.order : ad - bd;
    });
    var up = 0;
    var down = 0;
    incoming[id].forEach(function (edge, index) {
      edge.inIndex = index;
      edge.inCount = incoming[id].length;
      var sourceY = nodeCenter(flow.nodeById[edge.from]).y;
      if (index === 0) {
        edge.inPortOffset = 0;
      } else if (sourceY < targetY) {
        up += 1;
        edge.inPortOffset = -up * 18;
      } else {
        down += 1;
        edge.inPortOffset = down * 18;
      }
    });
  });
  Object.keys(pairs).forEach(function (key) {
    pairs[key].forEach(function (edge, index) {
      edge.pairIndex = index;
      edge.pairCount = pairs[key].length;
    });
  });

  return {
    nodes: flow.nodes,
    usedSegments: [],
    labelBoxes: [],
    bottomLane: Math.max.apply(null, flow.nodes.map(function (node) {
      return node.y + node.height;
    })) + 48
  };
}

function simplifyPoints(points) {
  var compact = [];
  points.forEach(function (point) {
    var previous = compact[compact.length - 1];
    if (!previous || previous.x !== point.x || previous.y !== point.y) compact.push(point);
  });
  for (var i = compact.length - 2; i > 0; i -= 1) {
    var a = compact[i - 1];
    var b = compact[i];
    var c = compact[i + 1];
    if ((a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y)) compact.splice(i, 1);
  }
  return compact;
}

function segmentHitsNode(a, b, node, padding) {
  var left = node.x - padding;
  var right = node.x + node.width + padding;
  var top = node.y - padding;
  var bottom = node.y + node.height + padding;
  if (a.y === b.y) {
    return a.y > top && a.y < bottom &&
      Math.max(Math.min(a.x, b.x), left) < Math.min(Math.max(a.x, b.x), right);
  }
  if (a.x === b.x) {
    return a.x > left && a.x < right &&
      Math.max(Math.min(a.y, b.y), top) < Math.min(Math.max(a.y, b.y), bottom);
  }
  return true;
}

function segmentsOverlap(a, b, c, d) {
  if (a.y === b.y && c.y === d.y && a.y === c.y) {
    return Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x)) <
      Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x));
  }
  if (a.x === b.x && c.x === d.x && a.x === c.x) {
    return Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y)) <
      Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y));
  }
  return false;
}

function segmentsCross(a, b, c, d) {
  if (a.y === b.y && c.x === d.x) {
    return c.x > Math.min(a.x, b.x) && c.x < Math.max(a.x, b.x) &&
      a.y > Math.min(c.y, d.y) && a.y < Math.max(c.y, d.y);
  }
  if (a.x === b.x && c.y === d.y) {
    return a.x > Math.min(c.x, d.x) && a.x < Math.max(c.x, d.x) &&
      c.y > Math.min(a.y, b.y) && c.y < Math.max(a.y, b.y);
  }
  return false;
}

function pathScore(points, from, to, context) {
  var score = Math.max(0, points.length - 2) * 240;
  for (var i = 1; i < points.length; i += 1) {
    var a = points[i - 1];
    var b = points[i];
    score += Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    context.nodes.forEach(function (node) {
      if (node.id === from.id || node.id === to.id) return;
      if (segmentHitsNode(a, b, node, 10)) score += 100000;
    });
    context.usedSegments.forEach(function (segment) {
      if (segmentsOverlap(a, b, segment[0], segment[1])) score += 900;
      else if (segmentsCross(a, b, segment[0], segment[1])) score += 320;
    });
  }
  return score;
}

function commitPath(points, context) {
  for (var i = 1; i < points.length; i += 1) {
    context.usedSegments.push([points[i - 1], points[i]]);
  }
  return points;
}

function connectorPoints(edge, nodesById, context) {
  var from = nodesById[edge.from];
  var to = nodesById[edge.to];
  var pairOffset = slotOffset(edge.pairIndex || 0, edge.pairCount || 1, 16);
  var outOffset = (edge.outPortOffset || 0) + pairOffset;
  var inOffset = (edge.inPortOffset || 0) + pairOffset;
  var candidates = [];

  if (edge.feedback || from.rank >= to.rank) {
    var bottomStart = verticalAnchor(from, "BOTTOM", outOffset);
    var bottomEnd = verticalAnchor(to, "BOTTOM", inOffset);
    var feedbackLane = context.bottomLane + edge.order * 14;
    candidates.push(simplifyPoints([
      bottomStart,
      { x: bottomStart.x, y: feedbackLane },
      { x: bottomEnd.x, y: feedbackLane },
      bottomEnd
    ]));
  } else {
    var start = sideAnchor(from, "RIGHT", outOffset);
    var end = sideAnchor(to, "LEFT", inOffset);

    if (Math.abs(start.y - end.y) <= 1) {
      candidates.push([start, end]);
    }

    var gap = end.x - start.x;
    if (gap > 0) {
      var laneOffset = slotOffset(edge.outIndex || 0, edge.outCount || 1, Math.max(0, gap - 36)) +
        pairOffset;
      var laneX = Math.max(start.x + 18, Math.min(end.x - 18, (start.x + end.x) / 2 + laneOffset));
      candidates.push(simplifyPoints([
        start,
        { x: laneX, y: start.y },
        { x: laneX, y: end.y },
        end
      ]));
    }

    var bypassY = context.bottomLane + edge.order * 14;
    candidates.push(simplifyPoints([
      start,
      { x: start.x + 20, y: start.y },
      { x: start.x + 20, y: bypassY },
      { x: end.x - 20, y: bypassY },
      { x: end.x - 20, y: end.y },
      end
    ]));
  }

  candidates.sort(function (a, b) {
    return pathScore(a, from, to, context) - pathScore(b, from, to, context);
  });
  return commitPath(candidates[0], context);
}

function boxesOverlap(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x &&
    a.y < b.y + b.height && a.y + a.height > b.y;
}

function getEdgeLabelPlacement(label, points, context) {
  var width = Math.max(32, normalizeLabel(label).length * 8.2 + 16);
  var height = 26;
  var segments = [];
  for (var i = 1; i < points.length; i += 1) {
    var a = points[i - 1];
    var b = points[i];
    segments.push({
      a: a,
      b: b,
      horizontal: a.y === b.y,
      length: Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
    });
  }
  segments.sort(function (a, b) {
    if (a.horizontal !== b.horizontal) return a.horizontal ? -1 : 1;
    return b.length - a.length;
  });

  var fractions = [0.5, 0.3, 0.7];
  var best = null;
  segments.forEach(function (segment) {
    fractions.forEach(function (fraction) {
      var x = segment.a.x + (segment.b.x - segment.a.x) * fraction;
      var y = segment.a.y + (segment.b.y - segment.a.y) * fraction;
      var box = { x: x - width / 2, y: y - height / 2, width: width, height: height };
      var score = segment.horizontal ? 0 : 80;
      if (segment.length < width + 12) score += 400;
      context.nodes.forEach(function (node) {
        if (boxesOverlap(box, {
          x: node.x - 6,
          y: node.y - 6,
          width: node.width + 12,
          height: node.height + 12
        })) score += 10000;
      });
      context.labelBoxes.forEach(function (other) {
        if (boxesOverlap(box, other)) score += 5000;
      });
      if (!best || score < best.score) best = { x: x, y: y, box: box, score: score };
    });
  });
  context.labelBoxes.push(best.box);
  return best;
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
  var pill = await createEdgeLabelPill(label);
  root.appendChild(pill);
  pill.x = roundValue(x - pill.width / 2, options);
  pill.y = roundValue(y - pill.height / 2, options);
  return pill;
}

async function createEdgeLabelPill(label) {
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
  return pill;
}

async function createVectorEdge(edge, nodesById, root, options, routingContext) {
  var from = nodesById[edge.from];
  var to = nodesById[edge.to];
  if (!from || !to) return;
  var points = connectorPoints(edge, nodesById, routingContext);
  var data = lineSvg(points, edge.dashed);
  var node = figma.createNodeFromSvg(data.svg);
  node.name = "arrow." + edge.from + "_to_" + edge.to;
  root.appendChild(node);
  node.x = roundValue(data.x, options);
  node.y = roundValue(data.y, options);
  if (edge.label) {
    var labelPlacement = getEdgeLabelPlacement(edge.label, points, routingContext);
    await createEdgeLabel(edge.label, labelPlacement.x, labelPlacement.y, root, options);
  }
}

function getNativeConnectorMagnets(fromNode, toNode, edge) {
  if (!fromNode || !toNode) return { start: "AUTO", end: "AUTO" };
  if (edge.feedback || fromNode.rank >= toNode.rank) {
    return { start: "BOTTOM", end: "BOTTOM" };
  }

  var fromCenter = nodeCenter(fromNode);
  var toCenter = nodeCenter(toNode);

  // When the source is left of the destination, explicitly enter through
  // the destination's left edge. This prevents FigJam from choosing TOP.
  if (fromCenter.x < toNode.x) return { start: "RIGHT", end: "LEFT" };
  if (fromCenter.x > toNode.x + toNode.width) return { start: "LEFT", end: "RIGHT" };
  if (fromCenter.y < toNode.y) return { start: "BOTTOM", end: "TOP" };
  if (fromCenter.y > toNode.y + toNode.height) return { start: "TOP", end: "BOTTOM" };

  return { start: "AUTO", end: "AUTO" };
}

function applyNativeCaptionBackground(connector) {
  if (!connector) return false;
  if (connector.text) {
    try {
      connector.text.fills = [solid(COLORS.white)];
    } catch (ignoreTextFill) {}
  }
  if (!connector.textBackground) return false;
  try {
    connector.textBackground.fills = [solid(COLORS.gray, 0.96)];
    connector.textBackground.cornerRadius = 4;
    return true;
  } catch (ignoreBackground) {
    return false;
  }
}

function shouldAttachCaptionToDestination(edge) {
  return Boolean(edge && edge.label && edge.outCount > 1);
}

function getDestinationCaptionSide(fromNode, toNode) {
  if (!fromNode || !toNode) return "LEFT";
  var fromCenter = nodeCenter(fromNode);
  var toCenter = nodeCenter(toNode);
  if (fromCenter.x < toNode.x) return "LEFT";
  if (fromCenter.x > toNode.x + toNode.width) return "RIGHT";
  if (fromCenter.y < toNode.y) return "TOP";
  if (fromCenter.y > toNode.y + toNode.height) return "BOTTOM";
  return "LEFT";
}

async function createDestinationCaption(edge, fromNode, toNode, toFrame, options) {
  var pill = await createEdgeLabelPill(edge.label);
  pill.name = "edge-label.destination." + edge.from + "_to_" + edge.to;
  toFrame.appendChild(pill);
  if ("layoutPositioning" in pill) pill.layoutPositioning = "ABSOLUTE";

  var side = getDestinationCaptionSide(fromNode, toNode);
  var offset = 12;
  if (side === "LEFT") {
    pill.x = roundValue(-pill.width - offset, options);
    pill.y = roundValue((toNode.height - pill.height) / 2, options);
  } else if (side === "RIGHT") {
    pill.x = roundValue(toNode.width + offset, options);
    pill.y = roundValue((toNode.height - pill.height) / 2, options);
  } else if (side === "TOP") {
    pill.x = roundValue((toNode.width - pill.width) / 2, options);
    pill.y = roundValue(-pill.height - offset, options);
  } else {
    pill.x = roundValue((toNode.width - pill.width) / 2, options);
    pill.y = roundValue(toNode.height + offset, options);
  }
  return pill;
}

// Tries native connectors first (works in FigJam); falls back to vector SVG if unavailable.
async function createFigJamConnector(edge, nodesById, nodeFrames, root, options, routingContext) {
  if (!figma.createConnector) {
    await createVectorEdge(edge, nodesById, root, options, routingContext);
    return;
  }
  var connector = null;
  try {
    var fromNode = nodesById[edge.from];
    var toNode = nodesById[edge.to];
    var magnets = getNativeConnectorMagnets(fromNode, toNode, edge);

    connector = figma.createConnector();
    connector.name = "connector." + edge.from + "_to_" + edge.to;
    connector.connectorLineType = "ELBOWED";
    if ("cornerRadius" in connector) connector.cornerRadius = 0;
    connector.connectorStart = { endpointNodeId: nodeFrames[edge.from].id, magnet: magnets.start };
    connector.connectorEnd = { endpointNodeId: nodeFrames[edge.to].id, magnet: magnets.end };
    connector.connectorEndStrokeCap = "ARROW_LINES";
    connector.strokes = [solid(COLORS.gray)];
    connector.strokeWeight = 1.5;
    if (edge.dashed) connector.dashPattern = [6, 5];
    if (edge.label && connector.text) {
      if (shouldAttachCaptionToDestination(edge)) {
        connector.text.characters = "";
        await createDestinationCaption(
          edge,
          fromNode,
          toNode,
          nodeFrames[edge.to],
          options
        );
      } else {
        connector.text.fontName = await loadFont("Semi Bold");
        connector.text.characters = edge.label;
        connector.text.fontSize = 14;
        applyNativeCaptionBackground(connector);
      }
    }
  } catch (error) {
    if (connector) connector.remove();
    await createVectorEdge(edge, nodesById, root, options, routingContext);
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

function shouldUseNativeConnectors(lineMode, editorType) {
  return lineMode === "connector" ||
    (lineMode === "auto" && editorType === "figjam");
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
  flow.nodeById = nodesById;
  var routingContext = buildRoutingContext(flow);
  var useNativeConnectors = shouldUseNativeConnectors(options.lineMode, figma.editorType);
  if (!useNativeConnectors) {
    root.resize(
      root.width,
      Math.max(root.height, routingContext.bottomLane + flow.edges.length * 14 + 48)
    );
  }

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

  // Auto mode keeps FigJam's native, node-attached connectors. Figma and
  // environments without connector support use the vector router as fallback.
  for (var e = 0; e < flow.edges.length; e += 1) {
    if (useNativeConnectors) {
      await createFigJamConnector(flow.edges[e], nodesById, nodeFrames, root, options, routingContext);
    } else {
      await createVectorEdge(flow.edges[e], nodesById, root, options, routingContext);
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
