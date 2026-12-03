// Viewer-local middle-button scrolling. No browser flags or extensions required.
(function () {
  "use strict";
  const container = document.getElementById("viewerContainer");
  if (!container) return;

  const controls = 'a[href], button, input, textarea, select, option, [role="button"], [role="textbox"], [role="dialog"], [contenteditable]:not([contenteditable="false"])';
  const deadZone = 12;
  let active = null;
  let frame = 0;
  let suppressedButton = null;
  let suppressionTimer = 0;

  function consume(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function suppressGesture(button) {
    suppressedButton = button;
    clearTimeout(suppressionTimer);
    suppressionTimer = setTimeout(() => { suppressedButton = null; }, 1_000);
  }

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    active?.marker.remove();
    active = null;
    document.documentElement.classList.remove("pdfjs-autoscroll-active");
    container.classList.remove("pdfjs-autoscroll-container");
  }

  function eligible(event) {
    return event.button === 1 && event.target instanceof Element && container.contains(event.target) &&
      !event.target.closest(controls) && !event.ctrlKey && !event.altKey && !event.metaKey &&
      (container.scrollHeight > container.clientHeight + 1 || container.scrollWidth > container.clientWidth + 1);
  }

  function velocity(distance) {
    const outside = Math.max(0, Math.abs(distance) - deadZone);
    return Math.sign(distance) * Math.min(1_800, 360 * Math.pow(outside / 80, 1.7));
  }

  function tick(now) {
    const current = active;
    if (!current) return;
    if (document.hidden || !container.isConnected || !container.clientWidth || !container.clientHeight) { stop(); return; }
    // Cap elapsed time after a stalled frame; never jump after a background pause.
    const seconds = Math.min(50, Math.max(0, now - current.time)) / 1_000;
    current.time = now;
    current.remainderX += current.horizontal ? velocity(current.x - current.originX) * seconds : 0;
    current.remainderY += current.vertical ? velocity(current.y - current.originY) * seconds : 0;
    const dx = Math.trunc(current.remainderX), dy = Math.trunc(current.remainderY);
    current.remainderX -= dx;
    current.remainderY -= dy;
    if (dx) container.scrollLeft += dx;
    if (dy) container.scrollTop += dy;
    frame = requestAnimationFrame(tick);
  }

  function start(event) {
    const horizontal = container.scrollWidth > container.clientWidth + 1;
    const vertical = container.scrollHeight > container.clientHeight + 1;
    const marker = document.createElement("div");
    marker.className = "pdfjs-autoscroll-anchor";
    marker.setAttribute("aria-hidden", "true");
    marker.title = "Desplazamiento automático · Esc para detener";
    marker.style.left = `${event.clientX}px`;
    marker.style.top = `${event.clientY}px`;
    marker.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24"><circle cx="12" cy="12" r="1.8"/>${vertical ? '<path d="m12 2-4 4h8z m0 20 4-4H8z"/>' : ""}${horizontal ? '<path d="m2 12 4 4V8z m20 0-4-4v8z"/>' : ""}</svg>`;
    document.body.append(marker);
    active = { marker, horizontal, vertical, originX: event.clientX, originY: event.clientY,
      x: event.clientX, y: event.clientY, held: true, dragged: false,
      time: performance.now(), remainderX: 0, remainderY: 0 };
    document.documentElement.classList.add("pdfjs-autoscroll-active");
    container.classList.add("pdfjs-autoscroll-container");
    container.focus({ preventScroll: true });
    suppressGesture(1);
    frame = requestAnimationFrame(tick);
  }

  // Stop an active gesture before PDF.js can start an annotation or follow a link.
  // For activation, keep the compatibility mousedown so it can cancel native
  // autoscroll too, including on Windows and Linux with the Blink flag enabled.
  window.addEventListener("pointerdown", event => {
    if (active) { stop(); suppressGesture(event.button); consume(event); }
    else if (eligible(event)) event.stopImmediatePropagation();
  }, true);

  window.addEventListener("mousedown", event => {
    if (suppressedButton === event.button) { consume(event); return; }
    if (active) { stop(); suppressGesture(event.button); consume(event); return; }
    if (!eligible(event)) return;
    consume(event);
    start(event);
  }, true);

  window.addEventListener("mousemove", event => {
    if (!active) return;
    active.x = event.clientX;
    active.y = event.clientY;
    if (active.held && Math.hypot(active.x - active.originX, active.y - active.originY) > 5) active.dragged = true;
  }, true);

  window.addEventListener("mouseup", event => {
    if (active && active.held && event.button === 1) {
      const dragged = active.dragged;
      active.held = false;
      suppressGesture(1);
      consume(event);
      if (dragged) stop();
    } else if (suppressedButton === event.button) consume(event);
  }, true);

  for (const type of ["click", "auxclick", "contextmenu"]) {
    window.addEventListener(type, event => {
      if (suppressedButton !== event.button) return;
      consume(event);
      if (type !== "contextmenu") {
        suppressedButton = null;
        clearTimeout(suppressionTimer);
      }
    }, true);
  }

  window.addEventListener("keydown", event => {
    if (!active) return;
    stop();
    if (event.key === "Escape") consume(event);
  }, true);
  window.addEventListener("wheel", stop, { passive: true, capture: true });
  window.addEventListener("blur", stop);
  window.addEventListener("pagehide", stop);
  window.addEventListener("resize", stop);
  window.addEventListener("pointercancel", stop, true);
  window.addEventListener("mouseout", event => { if (!event.relatedTarget) stop(); }, true);
  document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });
  window.addEventListener("message", event => {
    if (event.origin === location.origin && event.source === parent &&
      event.data?.type === "board-reader:visibility" && event.data.visible === false) stop();
  });
})();
