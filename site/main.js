const wall = document.querySelector('.wall');
const toggle = document.querySelector('.wall-toggle');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let visible = false;

function syncWall() {
  if (!reduced.matches && !wall.classList.contains('ready')) {
    for (const track of wall.children) {
      track.append(...Array.from(track.children, image => image.cloneNode()));
    }
    wall.classList.add('ready');
  }
  toggle.hidden = reduced.matches;
  const playing = visible && !document.hidden && !reduced.matches && !toggle.hasAttribute('data-paused');
  wall.classList.toggle('running', playing);
}

toggle.addEventListener('click', () => {
  const paused = toggle.toggleAttribute('data-paused');
  toggle.setAttribute('aria-label', paused ? 'Play wall animation' : 'Pause wall animation');
  syncWall();
});

new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  syncWall();
}).observe(wall);

document.addEventListener('visibilitychange', syncWall);
reduced.addEventListener('change', syncWall);
syncWall();
