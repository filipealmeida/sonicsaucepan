type NodeCircle = { x: number; y: number; radius: number };

export function nodeControls(node: NodeCircle): { add: NodeCircle; remove: NodeCircle } {
  const radius = Math.min(14, node.radius * 0.32);
  const y = node.y + node.radius * 0.44;
  return {
    add: { x: node.x + node.radius * 0.43, y, radius },
    remove: { x: node.x - node.radius * 0.43, y, radius },
  };
}
