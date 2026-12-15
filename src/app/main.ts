import './style.css';
import { mountShell } from './shell';

const root = document.getElementById('app');
if (!root) throw new Error('EchoView: #app element missing');
mountShell(root);
