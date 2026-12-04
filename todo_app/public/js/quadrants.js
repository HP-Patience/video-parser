export const QUADRANTS = [
  { priority: 3, key: 'q1', title: '紧急且重要', shortTitle: '紧急重要', icon: 'fire', color: 'var(--p1)' },
  { priority: 2, key: 'q2', title: '重要不紧急', shortTitle: '重要不紧急', icon: 'target', color: 'var(--p2)' },
  { priority: 1, key: 'q3', title: '紧急不重要', shortTitle: '紧急不重要', icon: 'bell', color: 'var(--p3)' },
  { priority: 0, key: 'q4', title: '不紧急不重要', shortTitle: '不紧急不重要', icon: 'list', color: 'var(--green)' }
];

export const QUADRANT_BY_PRIORITY = Object.fromEntries(
  QUADRANTS.map((quadrant) => [quadrant.priority, quadrant])
);

export function quadrantPriority(value) {
  const priority = Number(value);
  return QUADRANT_BY_PRIORITY[priority] ? priority : 0;
}

export function quadrantFor(priority) {
  return QUADRANT_BY_PRIORITY[quadrantPriority(priority)];
}
