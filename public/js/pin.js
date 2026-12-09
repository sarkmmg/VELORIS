/* ზედა მენიუს და მინი-პლეერის ფიქსაცია.
   ორივე ყოველთვის ეკრანის ზედა/ქვედა-ცენტრში რჩება, სქროლზე არ მოძრაობს და არ იცვლება
   ბრაუზერის zoom-ის / pinch-ის / ფანჯრის ზომის მიხედვით (visualViewport + devicePixelRatio კომპენსაცია). */

(function () {
  const baseDpr = window.devicePixelRatio || 1;
  let raf = 0;

  function metrics() {
    const vv = window.visualViewport;
    const pinch = vv ? vv.scale || 1 : 1;                    // მობილურის pinch-zoom
    const dpr = (window.devicePixelRatio || 1) / baseDpr;    // დესკტოპის/Tesla-ს ბრაუზერის zoom
    const z = Math.max(0.25, Math.min(6, pinch * dpr));
    return {
      z,
      dpr,
      x: vv ? vv.offsetLeft : 0,
      y: vv ? vv.offsetTop : 0,
      w: vv ? vv.width : window.innerWidth,
      h: vv ? vv.height : window.innerHeight
    };
  }

  function apply() {
    raf = 0;
    const m = metrics();
    const f = 1 / m.z;
    const root = document.documentElement;
    root.classList.add('pin-active');

    const header = document.getElementById('appHeader');
    if (header) {
      header.style.width = `${m.w * m.z}px`;
      header.style.transform = `translate(${m.x}px, ${m.y}px) scale(${f})`;
      // ადგილი კონტენტისთვის: ჰედერის რეალური (ფიქსირებული) სიმაღლე
      const pad = Math.ceil(header.offsetHeight / Math.max(0.25, m.dpr));
      root.style.setProperty('--hdr-h', `${pad}px`);
    }

    const pnav = document.getElementById('phoneNav');
    if (pnav && document.body.classList.contains('role-phone')) {
      pnav.style.width = `${m.w * m.z}px`;
      pnav.style.transform = `translate(${m.x}px, ${m.y + m.h - pnav.offsetHeight * f}px) scale(${f})`;
    }

    // ქვედა ხაზი: მარცხნივ იკონების პანელი, მის მარჯვნივ იმავე სიმაღლეზე მინი-პლეერი
    const dock = document.getElementById('bottomDock');
    let dockRight = m.x + 12 * f;
    if (dock && !document.body.classList.contains('role-phone')) {
      const dh = dock.offsetHeight;
      dock.style.transform = `translate(${m.x + 12 * f}px, ${m.y + m.h - (dh + 14) * f}px) scale(${f})`;
      dockRight = m.x + 12 * f + dock.offsetWidth * f;
    }
    const bar = document.getElementById('slimMusicBar');
    if (bar && !bar.classList.contains('hidden')) {
      const dw = dock ? dock.offsetWidth : 0;
      const bw = Math.max(260, Math.min(620, m.w * m.z - dw - 34));
      bar.style.width = `${bw}px`;
      const bh = bar.offsetHeight;
      const x = dockRight + 10 * f;
      const y = m.y + m.h - (bh + 14) * f;
      bar.style.transform = `translate(${x}px, ${y}px) scale(${f})`;
    }
  }

  let timer = 0;
  function schedule() {
    // ზუმის დროს ათობით ივენთი მოდის: ვაგროვებთ და ვაკეთებთ ერთხელ
    if (raf || timer) return;
    timer = setTimeout(() => { timer = 0; raf = requestAnimationFrame(apply); }, 60);
  }

  window.schedulePin = schedule;
  window.addEventListener('resize', schedule, { passive: true });
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('orientationchange', schedule);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', schedule);
    window.visualViewport.addEventListener('scroll', schedule);
  }
  document.addEventListener('app:ready', schedule);
  // ზომის ცვლილება (ვირტუალური კლავიატურა, ღილაკების გადანაწილება)
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(schedule);
    document.addEventListener('app:ready', () => {
      ['appHeader', 'slimMusicBar', 'phoneNav', 'bottomDock'].forEach((id) => { const el = document.getElementById(id); if (el) ro.observe(el); });
    });
  }
  // უსაფრთხოების ბადე: ზოგ ბრაუზერში zoom-ის ივენთი არ მოდის. ვამოწმებთ იშვიათად და მხოლოდ ცვლილებისას
  let lastKey = '';
  setInterval(() => {
    if (document.hidden) return;
    const m = metrics();
    const key = [m.z.toFixed(3), Math.round(m.x), Math.round(m.y), Math.round(m.w), Math.round(m.h)].join('|');
    if (key !== lastKey) { lastKey = key; schedule(); }
  }, 2500);
})();
