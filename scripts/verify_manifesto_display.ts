import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  MANIFESTO_COLLAPSED_HEIGHT_PX,
  MANIFESTO_COLLAPSED_LINES,
  shouldShowManifestoToggle,
} from '../components/ManifestoDisplay';

assert.equal(MANIFESTO_COLLAPSED_LINES, 5);
assert.equal(shouldShowManifestoToggle(MANIFESTO_COLLAPSED_HEIGHT_PX), false, 'short text has no disclosure control');
assert.equal(shouldShowManifestoToggle(MANIFESTO_COLLAPSED_HEIGHT_PX - 24), false, 'text fitting within five lines has no control');
assert.equal(shouldShowManifestoToggle(MANIFESTO_COLLAPSED_HEIGHT_PX + 24), true, 'long text starts with a collapsed disclosure control');

const component = await readFile(new URL('../components/ManifestoDisplay.tsx', import.meta.url), 'utf8');
assert.match(component, /const \[expanded, setExpanded\] = useState\(false\)/, 'each candidate component starts collapsed with independent state');
assert.match(component, /aria-expanded=\{expanded\}/, 'disclosure exposes its expanded state accessibly');
assert.match(component, /aria-controls=\{manifestoId\}/, 'disclosure identifies the controlled manifesto');
assert.match(component, /setExpanded\(\(current\) => !current\)/, 'the same control expands and collapses');
assert.match(component, /expanded \? 'Show less' : 'Read more'/, 'button label follows its state');
assert.match(component, /whitespace-pre-wrap break-words/, 'original line breaks are preserved and long text wraps');
assert.match(component, /“\{manifesto\}”/, 'the complete original manifesto is rendered without truncation');

const dashboard = await readFile(new URL('../pages/StudentDashboard.tsx', import.meta.url), 'utf8');
assert.match(dashboard, /<ManifestoDisplay manifesto=\{candidate\.manifesto\}\s*\/>/, 'each candidate card receives its original manifesto');
assert.doesNotMatch(dashboard, /Ask AI to analyze manifesto|AI Summary:|Analyzing\.\.\./, 'AI analysis controls and card output are removed');
assert.doesNotMatch(dashboard, /aiAnalysisErrors|analyzingId|handleAnalyze/, 'AI card error and loading state are removed');

console.log('Manifesto display verification: short/long threshold, collapse state, accessibility, independent candidate state, formatting and data preservation passed');
