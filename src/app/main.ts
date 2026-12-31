import './style.css';
import { DEFAULT_SECTOR } from '../core';
import { namedCondition } from '../pathology';
import { createBeat, type Beat } from './beat';
import { mountShell } from './shell';

const root = document.getElementById('app');
if (!root) throw new Error('EchoView: #app element missing');
// ?debug&condition=<id> (src/pathology) shows and plays the heart with that condition.
const query = new URLSearchParams(location.search);
const id = query.has('debug') ? query.get('condition') : null;
const condition = namedCondition(id ?? 'normal');
const shell = mountShell(root, id === null ? {} : { conditions: condition.conditions, playing: true });
// Hook for the browser tests and benchmarks (tests/scene), only with ?debug.
if (query.has('debug')) {
  const beatWith = (name: string): Beat => createBeat(shell, namedCondition(name).conditions);
  Object.assign(window, { __echoview: { ...shell, beatWith } });
  if (id !== null) {
    // as deep as its views need: the descending aorta and the pleura lie past the usual depth
    const depthMm = Math.max(DEFAULT_SECTOR.depthMm, ...condition.shownIn.map((s) => s.depthMm));
    shell.scene.setPose(shell.controls.pose(), { ...DEFAULT_SECTOR, depthMm });
    shell.beat.start();
  }
}
