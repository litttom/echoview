import './style.css';
import { mountShell } from './shell';

const root = document.getElementById('app');
if (!root) throw new Error('EchoView: #app element missing');
const shell = mountShell(root);
// Hook for the browser tests and benchmarks (tests/scene), only with ?debug.
if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { __echoview: shell });
