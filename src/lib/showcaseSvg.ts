import type { TemplateVariable } from "./svgFactory";

/**
 * "Crimson Showcase Montage" — poster-style double-exposure collage card.
 *
 * Design language (adapted from the reference poster): aged paper sheet with
 * burnt edges, torn diagonal paint bands, a ragged duotone close-up portrait
 * bleeding into the paint, a second full-body photo panel with feathered torn
 * edges, a giant distressed two-line name cut across the top, and a chamfered
 * near-black HUD plaque (AREA · VARIANT · EDITION · CARDCODE).
 *
 * Two photo slots:
 *   [[$IMAGE_URL]]     — subject panel (every variant has this automatically)
 *   [[$PORTRAIT_URL]]  — big close-up (custom variable; default = no face)
 *
 * Single-name characters: the LAST line resolves to "" and simply doesn't
 * render — the composer layout tolerates a one-line name.
 *
 * Theme fuel comes from this template's own schema (ACCENT / PAPER / INK...),
 * re-tinted per print without touching the artwork structure.
 */

export const SHOWCASE_VARIABLES: TemplateVariable[] = [
  { key: "PORTRAIT_URL", label: "Close-up portrait URL", type: "text", default: "" },
  { key: "ACCENT", label: "Paint band accent", type: "color", default: "#b51228" },
  { key: "ACCENT_DEEP", label: "Paint band shadow tone", type: "color", default: "#5e0b12" },
  { key: "PAPER", label: "Aged paper", type: "color", default: "#ede3d1" },
  { key: "INK", label: "Plaque ink", type: "color", default: "#17110b" },
];

export const SHOWCASE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 750 1050" width="750" height="1050">
  <defs>
    <clipPath id="sh-cardClip"><rect x="0" y="0" width="750" height="1050" rx="34"/></clipPath>

    <!-- Paper warm vignette (burnt sheet feeling) -->
    <radialGradient id="sh-vig" cx="50%" cy="42%" r="80%">
      <stop offset="0%" stop-color="#000000" stop-opacity="0"/>
      <stop offset="58%" stop-color="#000000" stop-opacity="0"/>
      <stop offset="80%" stop-color="#20100a" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="#170a05" stop-opacity="0.5"/>
    </radialGradient>

    <!-- Close-up vertical fade: ragged top, dissolving into the paint below -->
    <linearGradient id="sh-faceFadeV" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="52%" stop-color="#ffffff"/>
      <stop offset="72%" stop-color="#ffffff" stop-opacity="0.85"/>
      <stop offset="88%" stop-color="#ffffff" stop-opacity="0.3"/>
      <stop offset="97%" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>

    <!-- Subject panel fade: feather in below the name, out toward the plaque -->
    <linearGradient id="sh-subjFadeV" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0"/>
      <stop offset="9%" stop-color="#ffffff" stop-opacity="0.92"/>
      <stop offset="26%" stop-color="#ffffff" stop-opacity="1"/>
      <stop offset="82%" stop-color="#ffffff" stop-opacity="1"/>
      <stop offset="95%" stop-color="#ffffff" stop-opacity="0.5"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0.2"/>
    </linearGradient>

    <!-- Paper wash used to let photo edges melt into the sheet -->
    <linearGradient id="sh-paperWashL" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="[[$PAPER]]" stop-opacity="1"/>
      <stop offset="55%" stop-color="[[$PAPER]]" stop-opacity="0.55"/>
      <stop offset="100%" stop-color="[[$PAPER]]" stop-opacity="0"/>
    </linearGradient>

    <!-- Crimson duotone for the close-up: desaturate, crush, multiply accent, screen paper lift -->
    <filter id="sh-duo" x="-15%" y="-15%" width="130%" height="130%" color-interpolation-filters="sRGB">
      <feColorMatrix in="SourceGraphic" type="saturate" values="0" result="g"/>
      <feComponentTransfer in="g" result="hcv">
        <feFuncR slope="1.35" intercept="-0.12"/>
        <feFuncG slope="1.3" intercept="-0.1"/>
        <feFuncB slope="1.3" intercept="-0.1"/>
      </feComponentTransfer>
      <feFlood flood-color="[[$ACCENT]]" flood-opacity="1" result="fAcc"/>
      <feBlend in="fAcc" in2="hcv" mode="multiply" result="m1"/>
      <feFlood flood-color="[[$PAPER]]" flood-opacity="0.1" result="fPa"/>
      <feBlend in="fPa" in2="m1" mode="screen" result="m2"/>
      <feComponentTransfer>
        <feFuncR slope="1.05" intercept="0"/>
        <feFuncG slope="0.9" intercept="0.02"/>
        <feFuncB slope="0.92" intercept="0.02"/>
      </feComponentTransfer>
    </filter>

    <!-- Warm natural grade for the subject photo -->
    <filter id="sh-warm" x="-15%" y="-15%" width="130%" height="130%" color-interpolation-filters="sRGB">
      <feColorMatrix in="SourceGraphic" type="saturate" values="1.1"/>
      <feComponentTransfer>
        <feFuncR slope="1.06" intercept="-0.02"/>
        <feFuncG slope="1.02"/>
        <feFuncB slope="0.94" intercept="0.02"/>
      </feComponentTransfer>
    </filter>

    <!-- Torn paint band edges -->
    <filter id="sh-band" x="-20%" y="-20%" width="140%" height="140%">
      <feTurbulence type="fractalNoise" baseFrequency="0.012 0.017" numOctaves="3" seed="11" result="nz"/>
      <feDisplacementMap in="SourceGraphic" in2="nz" scale="34" xChannelSelector="R" yChannelSelector="G"/>
      <feGaussianBlur stdDeviation="0.7"/>
    </filter>

    <!-- Ragged photo erosion (coordinate-warp only — no blur, keeps photos sharp) -->
    <filter id="sh-erode" x="-18%" y="-18%" width="136%" height="136%">
      <feTurbulence type="fractalNoise" baseFrequency="0.032 0.03" numOctaves="3" seed="7" result="nz"/>
      <feDisplacementMap in="SourceGraphic" in2="nz" scale="15" xChannelSelector="R" yChannelSelector="G"/>
    </filter>

    <!-- Subject torn edges + feather -->
    <filter id="sh-torn" x="-18%" y="-18%" width="136%" height="136%">
      <feTurbulence type="fractalNoise" baseFrequency="0.02 0.024" numOctaves="3" seed="4" result="nz"/>
      <feDisplacementMap in="SourceGraphic" in2="nz" scale="26" xChannelSelector="R" yChannelSelector="G"/>
      <feGaussianBlur stdDeviation="2"/>
    </filter>

    <!-- Distressed stencil name -->
    <filter id="sh-grunge" x="-12%" y="-25%" width="124%" height="150%">
      <feTurbulence type="fractalNoise" baseFrequency="0.055 0.07" numOctaves="2" seed="23" result="nz"/>
      <feDisplacementMap in="SourceGraphic" in2="nz" scale="9" xChannelSelector="R" yChannelSelector="G"/>
      <feGaussianBlur stdDeviation="0.55"/>
    </filter>

    <!-- Test-print paper grain -->
    <filter id="sh-grain" x="0%" y="0%" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.7" numOctaves="2" seed="3" stitchTiles="stitch" result="nz"/>
      <feColorMatrix in="nz" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.9 0.9 0.9 0 -1.05"/>
    </filter>

    <filter id="sh-soft8"><feGaussianBlur stdDeviation="8"/></filter>
    <filter id="sh-soft4"><feGaussianBlur stdDeviation="4"/></filter>
    <filter id="sh-soft14"><feGaussianBlur stdDeviation="14"/></filter>

    <!-- mask: close-up fade region (solid longer, then dissolves into the paint) -->
    <mask id="sh-faceMask" maskUnits="userSpaceOnUse" x="262" y="110" width="488" height="680">
      <rect x="262" y="110" width="488" height="680" fill="url(#sh-faceFadeV)"/>
    </mask>
    <!-- mask: subject panel fade region -->
    <mask id="sh-subjMask" maskUnits="userSpaceOnUse" x="88" y="300" width="400" height="520">
      <rect x="88" y="300" width="400" height="520" fill="url(#sh-subjFadeV)"/>
    </mask>
  </defs>

  <g clip-path="url(#sh-cardClip)">
    <!-- ══ 1. Aged paper sheet ══ -->
    <rect width="750" height="1050" fill="[[$PAPER]]"/>

    <!-- Burnt edge deposits (under everything, really burn in the rim) -->
    <g fill="#241007" opacity="0.5">
      <ellipse cx="10" cy="14" rx="86" ry="60" filter="url(#sh-soft14)"/>
      <ellipse cx="740" cy="10" rx="80" ry="54" filter="url(#sh-soft14)"/>
      <ellipse cx="12" cy="1042" rx="80" ry="62" filter="url(#sh-soft14)"/>
      <ellipse cx="742" cy="1046" rx="88" ry="64" filter="url(#sh-soft14)"/>
      <ellipse cx="378" cy="6" rx="180" ry="20" filter="url(#sh-soft8)" opacity="0.5"/>
      <ellipse cx="6" cy="560" rx="22" ry="220" filter="url(#sh-soft8)" opacity="0.45"/>
      <ellipse cx="744" cy="540" rx="22" ry="240" filter="url(#sh-soft8)" opacity="0.45"/>
      <ellipse cx="400" cy="1046" rx="200" ry="20" filter="url(#sh-soft8)" opacity="0.5"/>
    </g>
    <rect width="750" height="1050" fill="url(#sh-vig)"/>

    <!-- ══ 2. Paint bands (torn swaths) ══ -->
    <!-- Upper-left deep crimson block -->
    <g filter="url(#sh-band)">
      <path d="M -20,-20 L 318,-20 C 262,86 292,176 214,290 C 156,372 196,462 84,540 C 46,564 8,600 -20,646 Z" fill="[[$ACCENT_DEEP]]"/>
      <path d="M 262,-20 C 216,110 246,214 158,320 C 104,388 134,452 22,524 L -20,546 L -20,240 Z" fill="[[$ACCENT]]" opacity="0.9"/>
      <!-- cream slash between the bands -->
      <path d="M 348,-16 C 306,96 330,190 260,300 C 210,378 240,452 150,522 C 118,548 92,572 66,606 L 30,606 C 96,520 130,442 172,352 C 226,236 224,96 282,-16 Z" fill="[[$PAPER]]" opacity="0.96"/>
    </g>

    <!-- Right mega-band (the crimson zone the close-up dissolves into) -->
    <g filter="url(#sh-band)">
      <path d="M 770,-20 L 770,1070 L 612,1070 C 636,934 556,854 586,722 C 610,612 536,562 556,462 C 574,372 494,322 466,244 C 442,182 476,82 428,24 C 416,4 420,-20 430,-20 Z" fill="[[$ACCENT]]"/>
      <path d="M 770,150 C 580,220 540,400 614,494 C 654,546 632,656 706,742 L 770,758 Z" fill="[[$ACCENT_DEEP]]" opacity="0.55"/>
      <path d="M 770,842 C 690,880 668,940 700,1000 L 770,1020 Z" fill="[[$ACCENT_DEEP]]" opacity="0.45"/>
      <path d="M 470,180 C 520,300 586,330 566,450 C 552,536 600,600 626,690 L 660,700 C 630,600 588,540 606,448 C 626,342 558,300 520,170 Z" fill="[[$PAPER]]" opacity="0.16"/>
    </g>

    <!-- Paint drips off the band edges -->
    <g fill="[[$ACCENT_DEEP]]" opacity="0.85">
      <path d="M 96,540 q 9,64 1,88 q -2,8 -9,4 q -7,-32 -4,-92 Z" filter="url(#sh-soft4)"/>
      <path d="M 152,508 q 8,74 2,102 q -2,9 -10,4 q -8,-38 -5,-106 Z" filter="url(#sh-soft4)"/>
      <path d="M 46,576 q 7,44 1,62 q -3,8 -9,3 q -6,-24 -4,-65 Z" filter="url(#sh-soft4)"/>
      <path d="M 620,700 q 10,110 3,146 q -2,10 -11,4 q -5,-64 -5,-150 Z" filter="url(#sh-soft4)"/>
      <path d="M 560,760 q 8,56 2,84 q -2,9 -9,4 q -7,-30 -5,-88 Z" filter="url(#sh-soft4)"/>
    </g>
    <g fill="[[$ACCENT]]">
      <circle cx="521" cy="836" r="4" opacity="0.8"/>
      <circle cx="633" cy="902" r="5" opacity="0.8"/>
      <circle cx="126" cy="664" r="4.6" opacity="0.8"/>
      <circle cx="70" cy="692" r="3.4" opacity="0.8"/>
      <circle cx="214" cy="330" r="3.2" opacity="0.5"/>
      <circle cx="420" cy="120" r="4.2" opacity="0.5"/>
    </g>

    <!-- Splatter fields -->
    <g fill="[[$ACCENT]]" opacity="0.75">
      <circle cx="120" cy="920" r="3.4"/><circle cx="152" cy="946" r="2.2"/><circle cx="104" cy="952" r="1.9"/>
      <circle cx="196" cy="912" r="2.6"/><circle cx="86" cy="898" r="2.4"/><circle cx="176" cy="972" r="2"/>
      <circle cx="142" cy="986" r="3"/><circle cx="60" cy="930" r="2.6"/><circle cx="238" cy="942" r="1.8"/>
    </g>
    <g fill="[[$ACCENT_DEEP]]" opacity="0.7">
      <circle cx="330" cy="64" r="3"/><circle cx="366" cy="44" r="2"/><circle cx="300" cy="40" r="2.2"/>
      <circle cx="692" cy="242" r="2.6"/><circle cx="708" cy="300" r="2"/><circle cx="352" cy="120" r="1.8"/>
    </g>

    <!-- ══ 3. Big close-up portrait, duotone into the paint ══ -->
    <g mask="url(#sh-faceMask)">
      <g filter="url(#sh-erode)">
        <image x="262" y="110" width="488" height="680" preserveAspectRatio="xMidYMin slice" href="[[$PORTRAIT_URL]]" filter="url(#sh-duo)"/>
      </g>
    </g>
    <!-- paper wash melts the close-up's left edge into the sheet -->
    <rect x="244" y="96" width="150" height="712" fill="url(#sh-paperWashL)" filter="url(#sh-soft8)" opacity="0.85"/>
    <!-- grunge erosion over the portrait's top (poster's eaten forehead) -->
    <g filter="url(#sh-band)" fill="[[$PAPER]]">
      <ellipse cx="470" cy="118" rx="150" ry="34" opacity="0.55"/>
      <ellipse cx="660" cy="140" rx="90" ry="26" opacity="0.4"/>
    </g>

    <!-- ══ 4. Distressed two-line name ══ -->
    <g font-family="'Arial Black','Archivo Black',Impact,'Helvetica Neue',sans-serif" font-weight="900" fill="[[$PAPER]]">
      <g opacity="0.5" fill="#2b1012" filter="url(#sh-soft4)">
        <text class="sh-nameCrunch" x="40" y="204" font-size="126" letter-spacing="2" textLength="432" lengthAdjust="spacingAndGlyphs">[[$NAME_FIRST]]</text>
        <text class="sh-nameCrunch" x="40" y="322" font-size="126" letter-spacing="1" textLength="486" lengthAdjust="spacingAndGlyphs">[[$NAME_LAST]]</text>
      </g>
      <g filter="url(#sh-grunge)" fill-opacity="0.94">
        <text class="sh-nameCrunch" x="38" y="198" font-size="126" letter-spacing="2" textLength="432" lengthAdjust="spacingAndGlyphs">[[$NAME_FIRST]]</text>
        <text class="sh-nameCrunch" x="38" y="316" font-size="126" letter-spacing="1" textLength="486" lengthAdjust="spacingAndGlyphs">[[$NAME_LAST]]</text>
      </g>
    </g>

    <!-- ══ 5. Subject photo panel — a print clipped onto the collage ══ -->
    <g mask="url(#sh-subjMask)">
      <g filter="url(#sh-torn)">
        <image x="88" y="300" width="400" height="520" preserveAspectRatio="xMidYMid slice" href="[[$IMAGE_URL]]" filter="url(#sh-warm)"/>
        <rect x="100" y="312" width="376" height="496" fill="none" stroke="#3a2c1e" stroke-width="2" stroke-opacity="0.35"/>
        <rect x="94" y="306" width="388" height="508" fill="none" stroke="[[$PAPER]]" stroke-width="5" stroke-opacity="0.25"/>
      </g>
    </g>
    <!-- warm ground shadow under the subject panel -->
    <rect x="110" y="806" width="360" height="34" fill="#1c0f08" filter="url(#sh-soft14)" opacity="0.22"/>

    <!-- ══ 6. Print wear: scratches + grain + vignette ══ -->
    <g stroke="#ffffff" opacity="0.18" stroke-width="1.4" filter="url(#sh-soft4)" fill="none">
      <path d="M 60,690 L 208,560"/>
      <path d="M 640,330 L 730,218"/>
    </g>
    <g stroke="#514033" opacity="0.22" stroke-width="1" filter="url(#sh-soft4)" fill="none">
      <path d="M 520,470 L 616,382"/>
      <path d="M 190,760 L 320,640"/>
    </g>
    <rect width="750" height="1050" filter="url(#sh-grain)" opacity="0.10"/>
    <rect width="750" height="1050" fill="url(#sh-vig)"/>

    <!-- ══ 7. HUD plaque ══ -->
    <g>
      <path d="M 40,1014 L 14,988 L 14,858 L 704,858 L 736,890 L 736,984 L 704,1014 Z" fill="[[$INK]]"/>
      <path d="M 40,1014 L 14,988 L 14,858 L 704,858 L 736,890 L 736,984 L 704,1014 Z" fill="url(#sh-grain)" opacity="0.16"/>
      <rect x="40" y="960" width="560" height="54" fill="url(#sh-grain)" opacity="0.22"/>
      <path d="M 14,858 L 704,858" stroke="[[$PAPER]]" stroke-opacity="0.22" stroke-width="1.4"/>
      <path d="M 736,890 L 736,984" stroke="[[$PAPER]]" stroke-opacity="0.14" stroke-width="1.2"/>
      <path d="M 40,1014 L 704,1014" stroke="#000000" stroke-opacity="0.5" stroke-width="2" filter="url(#sh-soft4)"/>
      <g stroke="#463a2c" stroke-opacity="0.9" stroke-width="1.3">
        <line x1="196" y1="884" x2="196" y2="988"/>
        <line x1="372" y1="884" x2="372" y2="988"/>
        <line x1="548" y1="884" x2="548" y2="988"/>
      </g>

      <!-- cell · AREA -->
      <g fill="[[$PAPER]]">
        <g transform="translate(40,896)">
          <rect x="1" y="6" width="13" height="10" rx="1.6"/>
          <path d="M 14.5,9 L 21,4.6 L 21,17.4 L 14.5,13 Z"/>
          <circle cx="3" cy="3.4" r="2.8"/>
          <circle cx="9.4" cy="3.4" r="2.2"/>
          <path d="M 4,17 L 11,17 L 7.5,21 Z"/>
        </g>
        <text x="76" y="910" font-family="Arial,Helvetica,sans-serif" font-size="10" font-weight="700" letter-spacing="2.4" fill-opacity="0.62">AREA</text>
        <text x="40" y="952" font-family="Arial,Helvetica,sans-serif" font-size="17" font-weight="700">[[$CATEGORY]]</text>
      </g>

      <!-- cell · VARIANT -->
      <g fill="[[$PAPER]]">
        <g transform="translate(216,894)">
          <path d="M 11,1 L 21,7.5 L 11,14 L 1,7.5 Z" transform="translate(0,6)"/>
          <path d="M 11,3 L 21,9.5 L 11,16 L 1,9.5 Z" transform="translate(0,0)" fill-opacity="0.55"/>
          <path d="M 11,5 L 21,11.5 L 11,18 L 1,11.5 Z" transform="translate(0,-6)" fill-opacity="0.32"/>
        </g>
        <text x="252" y="910" font-family="Arial,Helvetica,sans-serif" font-size="10" font-weight="700" letter-spacing="2.4" fill-opacity="0.62">VARIANT</text>
        <text x="216" y="952" font-family="Arial,Helvetica,sans-serif" font-size="17" font-weight="700">[[$VARIANT_NAME]]</text>
      </g>

      <!-- cell · EDITION -->
      <g fill="[[$PAPER]]">
        <g transform="translate(392,894)" fill="none" stroke="[[$PAPER]]" stroke-width="1.9">
          <path d="M 11,2 L 20.4,11 L 11,20 L 1.6,11 Z"/>
          <path d="M 11,6.4 L 16,11 L 11,15.6 L 6,11 Z" fill="[[$PAPER]]" stroke="none"/>
        </g>
        <text x="428" y="910" font-family="Arial,Helvetica,sans-serif" font-size="10" font-weight="700" letter-spacing="2.4" fill-opacity="0.62">EDITION</text>
        <text x="392" y="952" font-family="Arial,Helvetica,sans-serif" font-size="17" font-weight="700">[[$RARITY]]</text>
      </g>

      <!-- cell · CARDCODE -->
      <text x="568" y="910" font-family="Arial,Helvetica,sans-serif" font-size="10" font-weight="700" letter-spacing="2.4" fill="[[$PAPER]]" fill-opacity="0.62">CARDCODE</text>
      <text x="568" y="954" font-family="'Arial Black','Archivo Black',Impact,sans-serif" font-size="21" font-weight="900" fill="[[$ACCENT]]">#[[$CARD_CODE]]</text>
    </g>
  </g>
</svg>
`;
