// 星の計算（外のライブラリを使わない自前版）
// 惑星：JPL のケプラー要素（1800〜2050年向け）、月：Meeus の主な項、ハウス：プラシーダス
// 精度は 0.1° くらい。キャラのガチャ用なので、これで十分。
(function (G) {
  const R = Math.PI / 180;
  const n360 = x => ((x % 360) + 360) % 360;
  const sin = d => Math.sin(d * R), cos = d => Math.cos(d * R), tan = d => Math.tan(d * R);
  const atan2 = (y, x) => n360(Math.atan2(y, x) / R);

  // [a, e, I, L, 近日点, 昇交点] と1世紀あたりの変化
  const EL = {
    mercury: [[0.38709927, 0.20563593, 7.00497902, 252.25032350, 77.45779628, 48.33076593], [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081]],
    venus:   [[0.72333566, 0.00677672, 3.39467605, 181.97909950, 131.60246718, 76.67984255], [0.00000390, -0.00004107, -0.00078890, 58517.81538729, 0.00268329, -0.27769418]],
    earth:   [[1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0], [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0]],
    mars:    [[1.52371034, 0.09339410, 1.84969142, -4.55343205, -23.94362959, 49.55953891], [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343]],
    jupiter: [[5.20288700, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909], [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106]],
    saturn:  [[9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448], [-0.00125060, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794]],
    uranus:  [[19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.95427630, 74.01692503], [-0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589]],
    neptune: [[30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574], [0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664]],
    pluto:   [[39.48211675, 0.24882730, 17.14001206, 238.92903833, 224.06891629, 110.30393684], [-0.00031596, 0.00005170, 0.00004818, 145.20780515, -0.04062942, -0.01183482]],
  };

  function helio(name, T) {
    const [b, r] = EL[name];
    const [a, e, I, L, wp, O] = b.map((v, i) => v + r[i] * T);
    const w = wp - O;
    let M = n360(L - wp); if (M > 180) M -= 360;
    let E = M + (e / R) * sin(M);
    for (let k = 0; k < 8; k++) E -= (E - (e / R) * sin(E) - M) / (1 - e * cos(E));
    const xp = a * (cos(E) - e), yp = a * Math.sqrt(1 - e * e) * sin(E);
    const cw = cos(w), sw = sin(w), cO = cos(O), sO = sin(O), cI = cos(I), sI = sin(I);
    return [
      (cw * cO - sw * sO * cI) * xp + (-sw * cO - cw * sO * cI) * yp,
      (cw * sO + sw * cO * cI) * xp + (-sw * sO + cw * cO * cI) * yp,
      (sw * sI) * xp + (cw * sI) * yp,
    ];
  }

  function moonLon(T) {
    const D = n360(297.8501921 + 445267.1114034 * T), M = n360(357.5291092 + 35999.0502909 * T);
    const Mp = n360(134.9633964 + 477198.8675055 * T), F = n360(93.2720950 + 483202.0175233 * T);
    const E = 1 - 0.002516 * T;
    const t = [
      [6288774, 0, 0, 1, 0], [1274027, 2, 0, -1, 0], [658314, 2, 0, 0, 0], [213618, 0, 0, 2, 0],
      [-185116, 0, 1, 0, 0], [-114332, 0, 0, 0, 2], [58793, 2, 0, -2, 0], [57066, 2, -1, -1, 0],
      [53322, 2, 0, 1, 0], [45758, 2, -1, 0, 0], [-40923, 0, 1, -1, 0], [-34720, 1, 0, 0, 0],
      [-30383, 0, 1, 1, 0], [15327, 2, 0, 0, -2], [-12528, 0, 0, 1, 2], [10980, 0, 0, 1, -2],
      [10675, 4, 0, -1, 0], [10034, 0, 0, 3, 0], [8548, 4, 0, -2, 0], [-7888, 2, 1, -1, 0],
      [-6766, 2, 1, 0, 0], [-5163, 1, 0, -1, 0], [4987, 1, 1, 0, 0], [4036, 2, -1, 1, 0],
    ];
    let s = 0;
    for (const [c, d, m, mp, f] of t) s += c * Math.pow(E, Math.abs(m)) * sin(d * D + m * M + mp * Mp + f * F);
    return n360(218.3164477 + 481267.88123421 * T + s / 1e6);
  }

  // 日本時間の日時 → ユリウス日
  function jdFromJST(y, mo, d, h, mi) {
    const ut = Date.UTC(y, mo - 1, d, h, mi) - 9 * 3600e3;
    return ut / 86400000 + 2440587.5;
  }

  const ORDER = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];

  function planets(jd) {
    const T = (jd - 2451545) / 36525, prec = 1.396971 * T; // 歳差（度）
    const ea = helio('earth', T), out = {};
    out.sun = n360(atan2(-ea[1], -ea[0]) + prec);
    out.moon = moonLon(T);
    for (const p of ORDER.slice(2)) {
      const h = helio(p, T);
      out[p] = n360(atan2(h[1] - ea[1], h[0] - ea[0]) + prec);
    }
    return out;
  }

  // ASC・MC・プラシーダスのハウス
  function houses(jd, lat, lon) {
    const T = (jd - 2451545) / 36525;
    const eps = 23.4392911 - 0.0130042 * T;
    const ramc = n360(280.46061837 + 360.98564736629 * (jd - 2451545) + 0.000387933 * T * T + lon);
    const mc = atan2(sin(ramc), cos(ramc) * cos(eps));
    let asc = atan2(cos(ramc), -(sin(ramc) * cos(eps) + tan(lat) * sin(eps)));
    if (n360(asc - mc) > 180) asc = n360(asc + 180);
    const lonOfRA = ra => atan2(sin(ra), cos(ra) * cos(eps));
    const cusp = (f, night) => {
      let ra = n360(ramc + (night ? 180 - 90 * f : 90 * f));
      for (let k = 0; k < 12; k++) {
        const l = lonOfRA(ra);
        const dec = Math.asin(sin(eps) * sin(l)) / R;
        const x = Math.max(-1, Math.min(1, tan(lat) * tan(dec)));
        const ad = Math.asin(x) / R;
        ra = night ? n360(ramc + 180 - (90 - ad) * f) : n360(ramc + (90 + ad) * f);
      }
      return lonOfRA(ra);
    };
    const c = new Array(13);
    c[10] = mc; c[1] = asc;
    c[11] = cusp(1 / 3, false); c[12] = cusp(2 / 3, false);
    c[3] = cusp(1 / 3, true); c[2] = cusp(2 / 3, true);
    for (const i of [4, 5, 6, 7, 8, 9]) c[i] = n360(c[i <= 6 ? i + 6 : i - 6] + 180);
    return { asc, mc, cusps: c.slice(1) };
  }

  function houseOf(l, cusps) {
    for (let i = 0; i < 12; i++) {
      const a = cusps[i], b = cusps[(i + 1) % 12];
      if (n360(l - a) < n360(b - a)) return i + 1;
    }
    return 1;
  }

  function chart(b) { // b = {y,mo,d,h,mi,lat,lon}
    const jd = jdFromJST(b.y, b.mo, b.d, b.h, b.mi);
    const p = planets(jd), hs = houses(jd, b.lat, b.lon);
    const pos = {};
    for (const k of ORDER) pos[k] = { lon: p[k], sign: Math.floor(p[k] / 30), house: houseOf(p[k], hs.cusps) };
    pos.asc = { lon: hs.asc, sign: Math.floor(hs.asc / 30), house: 1 };
    pos.mc = { lon: hs.mc, sign: Math.floor(hs.mc / 30), house: 10 };
    return { birth: b, pos, cusps: hs.cusps };
  }

  G.Astro = { chart, planets, houses, jdFromJST, ORDER, n360 };
})(typeof window !== 'undefined' ? window : globalThis);
