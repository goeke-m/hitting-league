import './style.css';
import { route, start } from './router';
import { h } from './views/dom';
import { renderScores } from './views/scores';

route('/scores', (el) => renderScores(el, {}));
route('/scores/:date', (el, p) => renderScores(el, { date: p.date }));
route('/game', (el) => { el.append(h('p', {}, 'Games')); });
route('/teams', (el) => { el.append(h('p', {}, 'Teams')); });

start(document.getElementById('app')!);
