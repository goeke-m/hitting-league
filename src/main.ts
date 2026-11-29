import './style.css';
import { route, start } from './router';
import { h } from './views/dom';
import { renderScores } from './views/scores';
import { renderGameList } from './views/gameList';
import { renderScoring } from './views/scoring';

route('/scores', (el) => renderScores(el, {}));
route('/scores/:date', (el, p) => renderScores(el, { date: p.date }));
route('/game', (el) => renderGameList(el));
route('/game/:id', (el, p) => renderScoring(el, { id: p.id }));
route('/teams', (el) => { el.append(h('p', {}, 'Teams')); });

start(document.getElementById('app')!);
