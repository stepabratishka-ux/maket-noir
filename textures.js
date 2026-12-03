// Textures drawn in code.
import * as THREE from 'three';

const NAME = 'LUXARIA TECHNOLOGY';
const canvas = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

// Dealer plate as on the Luxaria show cars: black field, polished frame, "LUXARIA TECHNOLOGY" in serif capitals,
// the script logo "Технологии Роскоши" underneath. Redrawn once the web font and the logo image are ready.
export function plate() {
  const W = 1040, H = 280, c = canvas(W, H), g = c.getContext('2d');
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.flipY = false;
  const logo = new Image();
  const draw = () => {
    g.clearRect(0, 0, W, H);
    const fr = g.createLinearGradient(0, 0, 0, H);
    fr.addColorStop(0, '#f2f2f2'); fr.addColorStop(0.5, '#8d8d90'); fr.addColorStop(1, '#e6e6e6');
    g.fillStyle = fr; g.beginPath(); g.roundRect(0, 0, W, H, 26); g.fill();
    g.fillStyle = '#060607'; g.beginPath(); g.roundRect(12, 12, W - 24, H - 24, 18); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = 2; g.beginPath(); g.roundRect(24, 24, W - 48, H - 48, 12); g.stroke();
    g.fillStyle = '#f4f1ea'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    // the fallback serif is wider than Cormorant: shrink until the words fit inside the frame
    if ('letterSpacing' in g) g.letterSpacing = '5px';
    for (let px = 74; px > 40; px -= 2) {
      g.font = `500 ${px}px "Cormorant Garamond", "Times New Roman", serif`;
      if (g.measureText(NAME).width <= W - 110) break;
    }
    g.fillText(NAME, W / 2, 132);
    if (logo.complete && logo.naturalWidth) {
      // the logo PNG has generous margins: crop to the script and draw it centred
      const sx = logo.naturalWidth * 0.17, sw = logo.naturalWidth * 0.66, sy = logo.naturalHeight * 0.38, sh = logo.naturalHeight * 0.26;
      const dw = 430, dh = dw * sh / sw;
      g.globalCompositeOperation = 'lighten';         // the logo PNG has its own black, a shade off ours
      g.drawImage(logo, sx, sy, sw, sh, (W - dw) / 2, 160, dw, dh);
      g.globalCompositeOperation = 'source-over';
    }
    t.needsUpdate = true;
  };
  draw();
  logo.onload = draw;
  logo.src = 'assets/tex/logo_script.png';
  if (document.fonts) document.fonts.load('500 74px "Cormorant Garamond"').then(draw, () => {});
  return t;
}
