import './style.css';
import { mountShell } from './shell';

const root = document.getElementById('app');
if (!root) throw new Error('EchoView: #app element missing');
const shell = mountShell(root);
// Test hook for the browser benchmark (tests/scene/bench.spec.ts), only with ?debug.
if (new URLSearchParams(location.search).has('debug')) {
  (window as unknown as { __echoview: typeof shell }).__echoview = shell;
}
