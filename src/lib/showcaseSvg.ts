import type { TemplateVariable } from "./svgFactory";

/**
 * "Crimson Showcase Montage" — THE primary poster frame (fg/bg model).
 *
 * Composition (single 750×1050 card, print-ready):
 *   1. Aged paper sheet + burnt rim, test-print grain
 *   2. Torn paint field: ACCENT wash + ACCENT_2 slash + deep streaks,
 *      ragged displacement edges, drips + splatter (poster brush energy)
 *   3. BG close-up portrait ([[$BG_URL]]) — duotone BG_TONE, ragged top,
 *      dissolving right and bottom into the paint
 *   4. Giant distressed two-line caps name across the top (over bg, under fg)
 *   5. FG cutout ([[$FG_URL]], transparent PNG, bottom-anchored) standing on
 *      the plaque — falls back to the character artwork as a torn print
 *   6. Chamfered ink plaque: caps full name row, then
 *      [[$CATEGORY_ICON]] AREA · VARIANT · EDITION · CARDCODE (CODE cyan)
 *
 * Data model: fg_image / bg_image live on the character (uploadable, stored
 * in-db). Single-name characters skip the LAST line cleanly.
 */

export const SHOWCASE_VARIABLES: TemplateVariable[] = [
  { key: "ACCENT", label: "Primary paint band", type: "color", default: "#b51228" },
  { key: "ACCENT_2", label: "Secondary paint slash", type: "color", default: "#274a9c" },
  { key: "ACCENT_DEEP", label: "Deep shadow tone", type: "color", default: "#5e0b12" },
  { key: "BG_TONE", label: "Close-up duotone", type: "color", default: "#8f2432" },
  { key: "PAPER", label: "Aged paper", type: "color", default: "#ede3d1" },
  { key: "INK", label: "Plaque ink", type: "color", default: "#17110b" },
  { key: "CODE", label: "Card-code highlight", type: "color", default: "#38d1f2" },
];

export const SHOWCASE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 750 1050" width="750" height="1050">
  <defs>
    <clipPath id="sh-cardClip"><rect x="0" y="0" width="750" height="1050" rx="30"/></clipPath>

    <radialGradient id="sh-vig" cx="50%" cy="42%" r="80%">
      <stop offset="0%" stop-color="#000000" stop-opacity="0"/>
      <stop offset="56%" stop-color="#000000" stop-opacity="0"/>
      <stop offset="80%" stop-color="#20100a" stop-opacity="0.2"/>
      <stop offset="100%" stop-color="#170a05" stop-opacity="0.46"/>
    </radialGradient>

    <linearGradient id="sh-faceFadeV" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="55%" stop-color="#ffffff"/>
      <stop offset="76%" stop-color="#ffffff" stop-opacity="0.85"/>
      <stop offset="90%" stop-color="#ffffff" stop-opacity="0.3"/>
      <stop offset="98%" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>

    <linearGradient id="sh-paperWashL" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="[[$PAPER]]" stop-opacity="1"/>
      <stop offset="55%" stop-color="[[$PAPER]]" stop-opacity="0.5"/>
      <stop offset="100%" stop-color="[[$PAPER]]" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="sh-paperWashB" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="[[$PAPER]]" stop-opacity="0"/>
      <stop offset="45%" stop-color="[[$PAPER]]" stop-opacity="0.4"/>
      <stop offset="100%" stop-color="[[$PAPER]]" stop-opacity="0.95"/>
    </linearGradient>

    <!-- BG close-up duotone: desaturate → crush → multiply BG_TONE → paper lift -->
    <filter id="sh-duo" x="-15%" y="-15%" width="130%" height="130%" color-interpolation-filters="sRGB">
      <feColorMatrix in="SourceGraphic" type="saturate" values="0" result="g"/>
      <feComponentTransfer in="g" result="hcv">
        <feFuncR slope="1.3" intercept="-0.1"/>
        <feFuncG slope="1.26" intercept="-0.09"/>
        <feFuncB slope="1.26" intercept="-0.09"/>
      </feComponentTransfer>
      <feFlood flood-color="[[$BG_TONE]]" flood-opacity="1" result="fT"/>
      <feBlend in="fT" in2="hcv" mode="multiply" result="m1"/>
      <feFlood flood-color="[[$PAPER]]" flood-opacity="0.1" result="fPa"/>
      <feBlend in="fPa" in2="m1" mode="screen"/>
    </filter>

    <!-- Warm grade for a non-cutout fallback print -->
    <filter id="sh-warm" x="-15%" y="-15%" width="130%" height="130%" color-interpolation-filters="sRGB">
      <feColorMatrix in="SourceGraphic" type="saturate" values="1.08"/>
      <feComponentTransfer>
        <feFuncR slope="1.05" intercept="-0.02"/>
        <feFuncG slope="1.0"/>
        <feFuncB slope="0.93" intercept="0.02"/>
      </feComponentTransfer>
    </filter>

    <filter id="sh-band" x="-20%" y="-20%" width="140%" height="140%">
      <feTurbulence type="fractalNoise" baseFrequency="0.012 0.017" numOctaves="3" seed="11" result="nz"/>
      <feDisplacementMap in="SourceGraphic" in2="nz" scale="34" xChannelSelector="R" yChannelSelector="G"/>
      <feGaussianBlur stdDeviation="0.7"/>
    </filter>
    <filter id="sh-slash" x="-20%" y="-20%" width="140%" height="140%">
      <feTurbulence type="fractalNoise" baseFrequency="0.016 0.02" numOctaves="3" seed="17" result="nz"/>
      <feDisplacementMap in="SourceGraphic" in2="nz" scale="30" xChannelSelector="R" yChannelSelector="G"/>
      <feGaussianBlur stdDeviation="0.7"/>
    </filter>
    <filter id="sh-erode" x="-18%" y="-18%" width="136%" height="136%">
      <feTurbulence type="fractalNoise" baseFrequency="0.03 0.028" numOctaves="3" seed="7" result="nz"/>
      <feDisplacementMap in="SourceGraphic" in2="nz" scale="16" xChannelSelector="R" yChannelSelector="G"/>
    </filter>
    <filter id="sh-grunge" x="-12%" y="-25%" width="124%" height="150%">
      <feTurbulence type="fractalNoise" baseFrequency="0.055 0.07" numOctaves="2" seed="23" result="nz"/>
      <feDisplacementMap in="SourceGraphic" in2="nz" scale="10" xChannelSelector="R" yChannelSelector="G"/>
      <feGaussianBlur stdDeviation="0.55"/>
    </filter>
    <filter id="sh-grain" x="0%" y="0%" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.7" numOctaves="2" seed="3" stitchTiles="stitch" result="nz"/>
      <feColorMatrix in="nz" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.9 0.9 0.9 0 -1.05"/>
    </filter>

    <filter id="sh-soft4"><feGaussianBlur stdDeviation="4"/></filter>
    <filter id="sh-soft8"><feGaussianBlur stdDeviation="8"/></filter>
    <filter id="sh-soft14"><feGaussianBlur stdDeviation="14"/></filter>

    <!-- mask: bg close-up region -->
    <mask id="sh-faceMask" maskUnits="userSpaceOnUse" x="302" y="8" width="448" height="756">
      <rect x="302" y="8" width="448" height="756" fill="url(#sh-faceFadeV)"/>
    </mask>
  </defs>

  <g clip-path="url(#sh-cardClip)">
    <!-- ══ 1. Aged paper sheet ══ -->
    <rect width="750" height="1050" fill="[[$PAPER]]"/>
    <g fill="#241007" opacity="0.5">
      <ellipse cx="10" cy="14" rx="88" ry="60" filter="url(#sh-soft14)"/>
      <ellipse cx="742" cy="10" rx="82" ry="56" filter="url(#sh-soft14)"/>
      <ellipse cx="12" cy="1042" rx="82" ry="62" filter="url(#sh-soft14)"/>
      <ellipse cx="744" cy="1046" rx="90" ry="64" filter="url(#sh-soft14)"/>
      <ellipse cx="6" cy="540" rx="24" ry="230" filter="url(#sh-soft8)" opacity="0.45"/>
      <ellipse cx="744" cy="520" rx="24" ry="250" filter="url(#sh-soft8)" opacity="0.45"/>
    </g>
    <rect width="750" height="1050" fill="url(#sh-vig)"/>

    <!-- ══ 2. Paint field ══ -->
    <!-- Primary wash sweeping the right side and under the standing fg -->
    <g filter="url(#sh-band)">
      <path d="M 770,-20 L 770,1070 L 236,1070 C 336,930 300,830 396,724 C 462,650 396,556 430,458 C 462,372 428,296 478,212 C 518,146 494,58 546,-20 Z" fill="[[$ACCENT]]"/>
      <path d="M 770,150 C 580,224 530,404 610,498 C 652,550 628,660 706,744 L 770,760 Z" fill="[[$ACCENT_DEEP]]" opacity="0.5"/>
      <path d="M 770,836 C 686,876 664,938 698,1000 L 770,1020 Z" fill="[[$ACCENT_DEEP]]" opacity="0.42"/>
      <path d="M 520,190 C 566,300 620,344 596,452 C 580,540 626,612 652,700 L 686,708 C 656,604 616,544 634,450 C 654,344 590,300 556,180 Z" fill="[[$PAPER]]" opacity="0.14"/>
    </g>

    <!-- Secondary slash — left column sweep (flag-driver accent) -->
    <g filter="url(#sh-slash)">
      <path d="M -20,150 C 130,216 176,342 132,458 C 92,556 156,646 70,764 C 40,806 12,846 -20,876 Z" fill="[[$ACCENT_2]]"/>
      <path d="M 96,240 C 152,340 138,420 96,520 C 60,608 104,668 66,744 L -20,790 L -20,560 C 30,500 44,420 22,340 C 12,300 -2,262 -20,236 Z" fill="[[$ACCENT_DEEP]]" opacity="0.32"/>
    </g>
    <!-- Cream reveal slash between the paint fields -->
    <g filter="url(#sh-band)">
      <path d="M 426,-16 C 396,96 412,190 344,300 C 288,388 320,468 226,544 C 190,572 158,598 128,634 L 86,638 C 158,548 196,468 240,376 C 296,258 292,110 352,-16 Z" fill="[[$PAPER]]" opacity="0.92"/>
    </g>

    <!-- Drips + splatter -->
    <g fill="[[$ACCENT_DEEP]]" opacity="0.8">
      <path d="M 596,706 q 10,110 3,146 q -2,10 -11,4 q -5,-64 -5,-150 Z" filter="url(#sh-soft4)"/>
      <path d="M 536,760 q 8,56 2,84 q -2,9 -9,4 q -7,-30 -5,-88 Z" filter="url(#sh-soft4)"/>
      <path d="M 82,640 q 8,60 2,84 q -2,9 -10,4 q -8,-30 -5,-88 Z" filter="url(#sh-soft4)"/>
    </g>
    <g fill="[[$ACCENT]]">
      <circle cx="486" cy="836" r="4" opacity="0.75"/><circle cx="606" cy="898" r="5" opacity="0.75"/>
      <circle cx="96" cy="700" r="3.6" opacity="0.7"/><circle cx="128" cy="906" r="2.6" opacity="0.7"/>
      <circle cx="60" cy="934" r="2.8" opacity="0.7"/>
    </g>
    <g fill="[[$ACCENT_2]]" opacity="0.7">
      <circle cx="330" cy="60" r="2.8"/><circle cx="300" cy="38" r="2"/>
      <circle cx="708" cy="244" r="2.6"/><circle cx="688" cy="132" r="2.2"/>
    </g>

    <!-- ══ 3. BG close-up, duotone into the paint ══ -->
    <g mask="url(#sh-faceMask)">
      <g filter="url(#sh-erode)">
        <image x="302" y="8" width="448" height="756" preserveAspectRatio="xMidYMin slice" href="[[$BG_URL]]" filter="url(#sh-duo)"/>
      </g>
    </g>
    <rect x="284" y="-6" width="140" height="780" fill="url(#sh-paperWashL)" filter="url(#sh-soft8)" opacity="0.8"/>
    <rect x="302" y="700" width="448" height="130" fill="url(#sh-paperWashB)" filter="url(#sh-soft8)"/>
    <g filter="url(#sh-band)" fill="[[$PAPER]]">
      <ellipse cx="470" cy="16" rx="140" ry="30" opacity="0.5"/>
      <ellipse cx="660" cy="40" rx="84" ry="22" opacity="0.36"/>
    </g>

    <!-- ══ 5. FG cutout — stands on the plaque ══ -->
    <ellipse cx="360" cy="846" rx="268" ry="26" fill="#1c0f08" filter="url(#sh-soft14)" opacity="0.32"/>
    <g filter="url(#sh-erode)">
      <image x="64" y="170" width="626" height="680" preserveAspectRatio="xMidYMax meet" href="[[$FG_URL]]" filter="url(#sh-warm)"/>
    </g>

    <!-- ══ 4. Distressed two-line caps name — drawn ABOVE fg so the head never swallows it ══ -->
    <g font-family="'Arial Black','Archivo Black',Impact,'Helvetica Neue',sans-serif" font-weight="900">
      <g opacity="0.5" fill="#2b1012" filter="url(#sh-soft4)">
        <text x="34" y="158" font-size="142" letter-spacing="2" data-fit="440" textLength="440" lengthAdjust="spacingAndGlyphs">[[$NAME_FIRST]]</text>
        <text x="34" y="282" font-size="142" letter-spacing="1" data-fit="540" textLength="540" lengthAdjust="spacingAndGlyphs">[[$NAME_LAST]]</text>
      </g>
      <g filter="url(#sh-grunge)" fill="[[$PAPER]]" fill-opacity="0.95">
        <text x="32" y="152" font-size="142" letter-spacing="2" data-fit="440" textLength="440" lengthAdjust="spacingAndGlyphs">[[$NAME_FIRST]]</text>
        <text x="32" y="276" font-size="142" letter-spacing="1" data-fit="540" textLength="540" lengthAdjust="spacingAndGlyphs">[[$NAME_LAST]]</text>
      </g>
    </g>

    <!-- ══ 6. Print wear ══ -->
    <g stroke="#ffffff" opacity="0.16" stroke-width="1.4" filter="url(#sh-soft4)" fill="none">
      <path d="M 88,660 L 226,548"/><path d="M 640,320 L 726,214"/>
    </g>
    <rect width="750" height="1050" filter="url(#sh-grain)" opacity="0.1"/>
    <rect width="750" height="1050" fill="url(#sh-vig)"/>

    <!-- ══ 7. Plaque ══ -->
    <g>
      <path d="M 42,1014 L 14,986 L 14,858 L 704,858 L 736,890 L 736,984 L 704,1014 Z" fill="[[$INK]]"/>
      <path d="M 42,1014 L 14,986 L 14,858 L 704,858 L 736,890 L 736,984 L 704,1014 Z" fill="url(#sh-grain)" opacity="0.15"/>
      <path d="M 14,858 L 704,858" stroke="[[$PAPER]]" stroke-opacity="0.2" stroke-width="1.4"/>
      <path d="M 14,858 L 42,1014 L 704,1014 L 736,984" fill="none" stroke="[[$ACCENT_DEEP]]" stroke-opacity="0.75" stroke-width="2.4"/>
      <path d="M 42,1014 L 704,1014" stroke="#000000" stroke-opacity="0.5" stroke-width="2" filter="url(#sh-soft4)"/>

      <!-- Name row -->
      <text x="36" y="906" font-family="'Arial Black','Archivo Black',Impact,sans-serif" font-size="34" font-weight="900" letter-spacing="0.5" fill="[[$PAPER]]" textLength="560" lengthAdjust="spacingAndGlyphs">[[$NAME]]</text>
      <line x1="14" y1="924" x2="736" y2="924" stroke="#463a2c" stroke-opacity="0.55" stroke-width="1.2"/>

      <!-- Cells row -->
      <g stroke="#463a2c" stroke-opacity="0.85" stroke-width="1.3">
        <line x1="204" y1="936" x2="204" y2="996"/>
        <line x1="384" y1="936" x2="384" y2="996"/>
        <line x1="560" y1="936" x2="560" y2="996"/>
      </g>

      <!-- AREA (with the domain icon) -->
      <g fill="[[$PAPER]]" color="[[$PAPER]]">
        <g transform="translate(36,944) scale(1.05)">[[$CATEGORY_ICON]]</g>
        <text x="70" y="956" font-family="Arial,Helvetica,sans-serif" font-size="10" font-weight="700" letter-spacing="2.2" fill-opacity="0.6">AREA</text>
        <text x="70" y="974" font-family="Arial,Helvetica,sans-serif" font-size="16" font-weight="700">[[$CATEGORY]]</text>
      </g>

      <!-- VARIANT -->
      <g fill="[[$PAPER]]">
        <g transform="translate(222,940)">
          <path d="M 11,1 L 21,7 L 11,13 L 1,7 Z"/>
          <path d="M 1,11 L 11,17 L 21,11" fill="none" stroke="[[$PAPER]]" stroke-width="2"/>
          <path d="M 1,15.4 L 11,21.4 L 21,15.4" fill="none" stroke="[[$PAPER]]" stroke-width="2" stroke-opacity="0.55"/>
        </g>
        <text x="252" y="956" font-family="Arial,Helvetica,sans-serif" font-size="10" font-weight="700" letter-spacing="2.2" fill-opacity="0.6">VARIANT</text>
        <text x="222" y="974" font-family="Arial,Helvetica,sans-serif" font-size="16" font-weight="700">[[$VARIANT_NAME]]</text>
      </g>

      <!-- EDITION (rarity) -->
      <g>
        <g transform="translate(402,938)" fill="none" stroke="[[$PAPER]]" stroke-width="2">
          <path d="M 10,2 L 19.4,11 L 10,20 L 0.6,11 Z"/>
          <path d="M 10,6.4 L 15,11 L 10,15.6 L 5,11 Z" fill="[[$PAPER]]" stroke="none"/>
        </g>
        <text x="432" y="956" font-family="Arial,Helvetica,sans-serif" font-size="10" font-weight="700" letter-spacing="2.2" fill="[[$PAPER]]" fill-opacity="0.6">EDITION</text>
        <text x="402" y="974" font-family="Arial,Helvetica,sans-serif" font-size="16" font-weight="700" fill="[[$PAPER]]">[[$RARITY]]</text>
      </g>

      <!-- CARDCODE -->
      <text x="578" y="956" font-family="Arial,Helvetica,sans-serif" font-size="10" font-weight="700" letter-spacing="2.2" fill="[[$PAPER]]" fill-opacity="0.6">CARDCODE</text>
      <text x="578" y="978" font-family="'Arial Black','Archivo Black',Impact,sans-serif" font-size="20" font-weight="900" fill="[[$CODE]]">#[[$CARD_CODE]]</text>
    </g>
  </g>
</svg>
`;
