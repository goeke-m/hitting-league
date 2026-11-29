import './style.css';
import { route, start } from './router';
import { renderScores } from './views/scores';
import { renderGameList } from './views/gameList';
import { renderScoring } from './views/scoring';
import { renderTeams } from './views/teams';

route('/scores', (el) => renderScores(el, {}));
route('/scores/:date', (el, p) => renderScores(el, { date: p.date }));
route('/game', (el) => renderGameList(el));
route('/game/:id', (el, p) => renderScoring(el, { id: p.id }));
route('/teams', (el) => renderTeams(el));

start(document.getElementById('app')!);
