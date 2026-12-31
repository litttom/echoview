import './style.css';
import { DEFAULT_SECTOR } from '../core';
import { namedCondition } from '../pathology';
import { createBeat, type Beat } from './beat';
import { mountShell } from './shell';

const root = document.getElementById('app');
if (!root) throw new Error('EchoView: #app element missing');
const shell = mountShell(root);
// Hook for the browser tests and benchmarks (tests/scene), only with ?debug.
// ?debug&beat also plays the beating heart, ?debug&condition=<id> (src/pathology) one with that condition.
const query = new URLSearchParams(location.search);
if (query.has('debug')) {
  const id = query.get('condition');
  const condition = namedCondition(id ?? 'normal');
  const beatWith = (name: string): Beat => createBeat(shell, namedCondition(name).conditions);
  const beat = beatWith(condition.id);
  Object.assign(window, { __echoview: { ...shell, beat, beatWith } });
  if (id !== null) {
    // as deep as its views need: the descending aorta and the pleura lie past the usual depth
    const depthMm = Math.max(DEFAULT_SECTOR.depthMm, ...condition.shownIn.map((s) => s.depthMm));
    shell.scene.setPose(shell.controls.pose(), { ...DEFAULT_SECTOR, depthMm });
  }
  if (id !== null || query.has('beat')) beat.start();
}
