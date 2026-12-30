import './style.css';
import { createBeat } from './beat';
import { mountShell } from './shell';

const root = document.getElementById('app');
if (!root) throw new Error('EchoView: #app element missing');
const shell = mountShell(root);
// Hook for the browser tests and benchmarks (tests/scene), only with ?debug; ?debug&beat also plays the beating heart.
const query = new URLSearchParams(location.search);
if (query.has('debug')) {
  const beat = createBeat(shell);
  Object.assign(window, { __echoview: { ...shell, beat } });
  if (query.has('beat')) beat.start();
}
