// Intersect each display triangle with z = height. The parity of the resulting
// segment fan fills material regions while preserving the four through-holes.
export function sliceTriangles(positions, height) {
  const fan = [];
  const pocket = [];
  const anchor = [-0.1, -0.1, height];
  for (let i = 0; i < positions.length; i += 9) {
    const points = [];
    for (let j = 0; j < 3; j++) {
      const a = i + 3 * j;
      const b = i + 3 * ((j + 1) % 3);
      const za = positions[a + 2], zb = positions[b + 2];
      if ((za < height) === (zb < height)) continue;
      const t = (height - za) / (zb - za);
      points.push([positions[a] + t * (positions[b] - positions[a]),
                   positions[a + 1] + t * (positions[b + 1] - positions[a + 1]), height]);
    }
    if (points.length !== 2) continue;
    const [a, b] = points;
    fan.push(...anchor, ...a, ...b);
    const x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2;
    if (x < 0.16 && y > 0.121 && y < 0.247) pocket.push(points);
  }
  return {fan: new Float32Array(fan), pocket};
}

// Adjacent triangles share endpoints. Join their segments so a dashed
// contour keeps its dash phase as it crosses triangle boundaries.
export function contourChains(segments) {
  const key = p => p[0].toFixed(6) + ',' + p[1].toFixed(6);
  const graph = new Map();
  for (const [a, b] of segments) {
    if (key(a) === key(b)) continue;
    for (const [point, neighbor] of [[a,b],[b,a]]) {
      const id = key(point);
      if (!graph.has(id)) graph.set(id, {point, neighbors:new Set()});
      graph.get(id).neighbors.add(key(neighbor));
    }
  }
  const chains = [];
  const nodes = [...graph].sort((a,b) => a[1].neighbors.size - b[1].neighbors.size);
  for (const [start, node] of nodes) {
    while (node.neighbors.size) {
      const chain = [node.point];
      let id = start;
      while (graph.get(id).neighbors.size) {
        const neighbors = graph.get(id).neighbors;
        const next = neighbors.values().next().value;
        neighbors.delete(next);
        graph.get(next).neighbors.delete(id);
        chain.push(graph.get(next).point);
        id = next;
      }
      chains.push(chain);
    }
  }
  return chains;
}
