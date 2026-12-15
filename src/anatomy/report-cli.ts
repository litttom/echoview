/**
 * Print the anatomy report as JSON (the `anatomy-parts` view's data):
 *   npx vite-node src/anatomy/report-cli.ts > docs/echoview-v1.views/anatomy-parts/data.json
 */
import { anatomyReport } from './report';

console.log(JSON.stringify(anatomyReport(), null, 1));
