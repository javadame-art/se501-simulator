// Готовит учебный компьютер к шагу урока. Шаги с одинаковым practice.world продолжают друг друга:
// если предыдущие ещё не выполнены, их решения проигрываются автоматически.
import { World } from './world.js';

export const isWorkspace = (s) => s.practice?.type === 'workspace';
export const worldName = (s) => s.practice.world ?? s.id;

export function groupOf(lesson, step) {
  return lesson.steps.filter((s) => isWorkspace(s) && worldName(s) === worldName(step));
}

export function buildWorld(lesson, step) {
  const world = new World();
  world.run(lesson.worlds?.[worldName(step)] ?? []);
  for (const s of groupOf(lesson, step)) {
    world.run(s.practice.setup ?? []);
    if (s === step) break;
    world.run(s.practice.solution);
    world.done.push(s.id);
  }
  world.done.push(`${step.id}:setup`);
  return settle(world);
}

export function prepareWorld(lesson, step, saved) {
  const group = groupOf(lesson, step);
  const before = group.slice(0, group.indexOf(step)).map((s) => s.id);
  if (saved && before.every((id) => saved.done?.includes(id))) {
    const world = new World(saved);
    if (!world.done.includes(`${step.id}:setup`)) {
      world.run(step.practice.setup ?? []);
      world.done.push(`${step.id}:setup`);
    }
    return settle(world);
  }
  return buildWorld(lesson, step);
}

function settle(world) {
  world.log = [];
  world.screen = [];
  world.hub.d.visited = [];
  return world;
}
