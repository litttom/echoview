// Prints the app's View row (plan step M1) as JSON, for generate.py:
//   npx vite-node docs/echoview-v1.views/view-coverage/linked-cli.ts
import { viewButtons } from '../../../src/app/linking';
import { viewPresets } from '../../../src/views';

console.log(JSON.stringify(viewButtons(viewPresets())));
