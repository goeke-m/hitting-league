import './style.css';
import { route, start } from './router';
import { h } from './views/dom';

route('/scores', (el) => { el.append(h('p', {}, 'Scores')); });
route('/game', (el) => { el.append(h('p', {}, 'Games')); });
route('/teams', (el) => { el.append(h('p', {}, 'Teams')); });

start(document.getElementById('app')!);
