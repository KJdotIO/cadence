import { render } from 'solid-js/web';

import './styles/base.css';
import './styles/app.css';
import './styles/page.css';
import './styles/playlist.css';
import './styles/songs.css';
import './styles/player.css';
import './styles/shelves.css';
import './styles/artist.css';
import './styles/browse.css';
import './styles/search.css';
import './styles/local.css';
import './styles/room.css';
import './styles/settings.css';
import './styles/welcome.css';
import { App } from './app';
import { type Bridge, connect } from './client';
import { Mini } from './mini';

const view = new URLSearchParams(location.search).get('view');
const { cadence } = window as unknown as { cadence: Bridge };

document.documentElement.dataset.view = view ?? 'main';
document.documentElement.dataset.platform = cadence.platform;
void connect(cadence);
render(
  () => (view === 'mini' ? <Mini /> : <App />),
  document.querySelector('#root')!,
);
