// Lenis turns its smoothing off when the system asks for reduced motion.
const lenis = new Lenis({ autoRaf: true });

// Lenis's own anchor handling lets the browser jump first, so do it here.
document.querySelector('.guide').addEventListener('click', event => {
  if (event.metaKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  const setup = document.querySelector('#setup');
  history.pushState(null, '', '#setup');
  setup.focus({ preventScroll: true });
  lenis.scrollTo(setup);
});

const wall = document.querySelector('.wall');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let visible = false;

function syncWall() {
  if (!reduced.matches && !wall.classList.contains('ready')) {
    for (const track of wall.children) {
      track.append(...Array.from(track.children, image => image.cloneNode()));
    }
    wall.classList.add('ready');
  }
  const playing = visible && !document.hidden && !reduced.matches;
  wall.classList.toggle('running', playing);
}

new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  syncWall();
}).observe(wall);

document.addEventListener('visibilitychange', syncWall);
reduced.addEventListener('change', syncWall);
syncWall();
