/**
 * Prints the views report as JSON: `data` (the `view-coverage` view's data,
 * before the guideline review is added) and `svgs` (the preset slice images,
 * by view id). Written to disk, with docs/views-reference.md, by
 *   python3 docs/echoview-v1.views/view-coverage/generate.py
 */
import { viewsReport } from './report';

const { rows, svgs } = viewsReport();
const data = {
  generated_by: 'python3 docs/echoview-v1.views/view-coverage/generate.py',
  total: rows.length,
  passing: rows.filter((r) => r.pass).length,
  views: rows,
};
console.log(JSON.stringify({ data, svgs }));
