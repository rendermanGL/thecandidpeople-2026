// Site-wide effects: fade-in reveals on scroll
(function () {
  const revealed = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window && revealed.length) {
    const io = new IntersectionObserver(entries => {
      entries.forEach(e => {
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    revealed.forEach(el => io.observe(el));
  } else {
    revealed.forEach(el => el.classList.add('in'));
  }

  // Mobile menu toggle (no inline handlers — CSP-friendly)
  const toggle = document.querySelector('.nav-toggle');
  if (toggle) toggle.addEventListener('click', () => document.body.classList.toggle('nav-open'));

  // Close the mobile sidebar after choosing a link
  document.querySelectorAll('.sidebar a').forEach(a =>
    a.addEventListener('click', () => document.body.classList.remove('nav-open')));
})();
