/* Menu, en-tête, apparitions et écran de chargement */
{
  const body = document.body, top = document.querySelector('.top'), menu = document.querySelector('.menu');
  const toggle = on => { body.classList.toggle('open', on); menu.setAttribute('aria-expanded', on); };
  menu.addEventListener('click', () => toggle(!body.classList.contains('open')));
  document.getElementById('nav').addEventListener('click', e => { if (e.target.closest('a')) toggle(false); });
  addEventListener('keydown', e => { if (e.key === 'Escape') toggle(false); });

  // L'en-tête s'efface en descendant et revient en remontant
  let last = scrollY;
  const onScroll = () => {
    const y = scrollY; top.classList.toggle('solid', y > 40);
    if (Math.abs(y - last) > 6) { top.classList.toggle('away', y > last && y > 300); last = y; }
  };
  addEventListener('scroll', onScroll, { passive: true }); onScroll();
  top.addEventListener('focusin', () => top.classList.remove('away'));
  document.getElementById('year').textContent = new Date().getFullYear();

  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.35 });
  document.querySelectorAll('.panel').forEach(p => io.observe(p));

  // Idée, créativité, innovation : le texte suit le défilement
  const track = document.querySelector('.track');
  if (track) {
    const steps = [...track.querySelectorAll('.copy')]; let shown = -1;
    const step = () => { const b = track.getBoundingClientRect(), p = -b.top / Math.max(b.height - innerHeight, 1), i = p < 0.25 ? 0 : p < 0.52 ? 1 : p < 0.78 ? 2 : 3; if (i !== shown) { shown = i; steps.forEach((s, j) => s.classList.toggle('on', j === i)); } };
    addEventListener('scroll', step, { passive: true }); addEventListener('resize', step); step();
  }

  const bar = document.querySelector('#loader i');
  if (bar) {
    let done = false;
    const end = () => { done = true; bar.style.transform = 'none'; body.classList.add('is-loaded'); };
    window.BelldonnLoader = { set: v => { bar.style.transform = `scaleX(${v / 100})`; }, done: () => { body.classList.remove('no-webgl'); end(); }, fail: () => { body.classList.add('no-webgl'); end(); } };
    // Si la 3D ne charge pas, l'image fixe prend le relais
    setTimeout(() => { if (!done) window.BelldonnLoader.fail(); }, 15000);
  }
}
