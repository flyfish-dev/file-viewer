const legacyPptxCss = `
.slide{position:relative;border:0;border-radius:0;overflow:hidden;margin-bottom:50px;margin-left:auto;margin-right:auto;z-index:100}
.slide div.block{position:absolute;top:0;left:0;width:100%;line-height:1}
.slide div.content{display:flex;flex-direction:column}
.slide div.diagram-content{display:flex;flex-direction:column}
.slide div.content-rtl{display:flex;flex-direction:column;direction:rtl}
.slide .pregraph-rtl{direction:rtl}
.slide .pregraph-ltr{direction:ltr}
.slide .pregraph-inherit{direction:inherit}
.slide .slide-prgrph{width:100%}
.slide .line-break-br::before{content:"\\A";white-space:pre}
.slide div.v-up{justify-content:flex-start}
.slide div.v-mid{justify-content:center}
.slide div.v-down{justify-content:flex-end}
.slide div.h-left{justify-content:flex-start;align-items:flex-start;text-align:left}
.slide div.h-left-rtl{justify-content:flex-end;align-items:flex-end;text-align:left}
.slide div.h-mid{justify-content:center;align-items:center;text-align:center}
.slide div.h-right{justify-content:flex-end;align-items:flex-end;text-align:right}
.slide div.h-right-rtl{justify-content:flex-start;align-items:flex-start;text-align:right}
.slide div.h-just,.slide div.h-dist{text-align:justify}
.slide div.up-left{justify-content:flex-start;align-items:flex-start;text-align:left}
.slide div.up-center{justify-content:flex-start;align-items:center}
.slide div.up-right{justify-content:flex-start;align-items:flex-end}
.slide div.center-left{justify-content:center;align-items:flex-start;text-align:left}
.slide div.center-center{justify-content:center;align-items:center}
.slide div.center-right{justify-content:center;align-items:flex-end}
.slide div.down-left{justify-content:flex-end;align-items:flex-start;text-align:left}
.slide div.down-center{justify-content:flex-end;align-items:center}
.slide div.down-right{justify-content:flex-end;align-items:flex-end}
.slide li.slide{margin:10px 0;font-size:18px}
.slide table{position:absolute;table-layout:fixed;box-sizing:border-box;overflow:hidden}
.slide table tr,.slide table td{box-sizing:border-box;min-width:0;overflow:hidden}
.slide .pptx-table-cell-content{box-sizing:border-box;min-height:0;overflow:hidden}
.slide [data-pptx-slide-link]{cursor:pointer}
.slide [data-pptx-slide-link]:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
.slide svg.drawing{position:absolute;overflow:visible}
.slide-background [data-pptx-duotone] + svg.drawing,
.slide-background [data-pptx-duotone]:has(+ canvas[data-pptx-backdrop]){display:none!important}
/* Chart shapes need renderer-owned styling even in offline / Shadow DOM hosts.
   Without it SVG's default black fill closes line and axis paths into polygons. */
.slide .pptx-chart-surface svg{font:10px sans-serif;overflow:hidden}
.slide .pptx-chart-surface .bb-axis path,.slide .pptx-chart-surface .bb-axis line{fill:none;stroke:currentColor}
.slide .pptx-chart-surface .bb-line{fill:none;stroke-width:1px}
.slide .pptx-chart-surface .bb-bar{stroke-width:0}
.slide .pptx-chart-surface .bb-area{stroke-width:0;opacity:.2}
.slide .pptx-chart-surface .bb-chart-arc path{stroke:#fff}
.slide .pptx-chart-surface .bb-chart-arc text{fill:#fff;font-size:13px}
.slide .pptx-chart-surface .bb-grid line{fill:none;stroke:#aaa}
.slide .pptx-chart-surface .bb-xgrid,.slide .pptx-chart-surface .bb-ygrid{stroke-dasharray:3 3}
.slide .pptx-chart-surface .bb-xgrid-focus,.slide .pptx-chart-surface .bb-ygrid-focus{pointer-events:none}
.slide .pptx-chart-surface .bb-legend-item{font-size:12px}
.slide .pptx-chart-surface .bb-tooltip-container{z-index:10;pointer-events:none}
.slide .pptx-chart-surface table.bb-tooltip{position:static;width:auto;table-layout:auto;background:#fff;color:#172033;border:1px solid #ccc;opacity:.95;font-size:12px}
.slide .pptx-chart-surface .bb-tooltip td,.slide .pptx-chart-surface .bb-tooltip th{padding:4px 6px}

`;

const PPTX_CONTENT_STYLE_SCOPE = '.flyfish-pptx-content';

/**
 * The legacy engine emits class-only selector lists. Prefix each top-level
 * class rule so light-DOM consumers do not inherit generic `.slide` or
 * generated `._css_*` rules from a renderer-local style element.
 */
export const scopePptxContentStyleText = (cssText: string) => cssText.replace(
  /(^|})\s*(\.[^{}]+)\{/g,
  (_match, boundary: string, selectorList: string) => {
    const scopedSelectors = selectorList
      .split(',')
      .map(selector => `${PPTX_CONTENT_STYLE_SCOPE} ${selector.trim()}`)
      .join(',');
    return `${boundary}${scopedSelectors}{`;
  }
);

export const pptxViewerCss = `
.flyfish-pptx-scale-box{position:relative;box-sizing:border-box;max-width:100%;margin:0 auto;min-width:0}
.flyfish-pptx-content{position:absolute;top:0;left:0;box-sizing:border-box;max-width:none;min-width:0;transform-origin:top left;will-change:transform}
.flyfish-pptx-content[data-render-state="loading"]{opacity:.82}
.flyfish-pptx-slide-slot{display:flow-root;box-sizing:border-box;width:100%;min-width:0}
.flyfish-pptx-slide-error{display:flex;align-items:center;justify-content:center;background:#fff7ed!important;color:#9a3412}
.flyfish-pptx-slide-error-card{display:grid;gap:10px;max-width:70%;padding:24px;border:1px solid #fdba74;border-radius:12px;background:#fff;text-align:center;font:14px/1.5 system-ui,sans-serif}
.flyfish-pptx-slide-error-card strong{font-size:18px}
.flyfish-pptx-content .slide{background:#fff;box-shadow:0 18px 36px rgba(18,35,52,.12)}
.flyfish-pptx-thumbnail{display:block;box-sizing:border-box;width:min(960px,100%);height:auto;margin:0 auto 28px;border-radius:12px;background:#fff;box-shadow:0 18px 36px rgba(18,35,52,.14)}
${scopePptxContentStyleText(legacyPptxCss)}
.flyfish-pptx-content > .slide:last-of-type{margin-bottom:0}
.flyfish-pptx-slide-slot:last-of-type > .slide{margin-bottom:0}
.flyfish-pptx-export .flyfish-pptx-scale-box{max-width:none;width:max-content}
.flyfish-pptx-export .flyfish-pptx-content{position:relative;inset:auto;will-change:auto}
.flyfish-pptx-export .flyfish-pptx-content .slide{box-shadow:none}
.flyfish-pptx-export .slide :is(img, canvas, svg, video){max-width:none}
.flyfish-pptx-presentation{position:fixed;inset:0;z-index:2147483000;display:block;overflow:hidden;background:#000;cursor:default;user-select:none;-webkit-user-select:none}
.flyfish-pptx-presentation:focus{outline:none}
.flyfish-pptx-presentation-stage{position:absolute;inset:0;overflow:hidden}
.flyfish-pptx-embedded{position:relative;width:100%;height:100%;min-width:0;min-height:0;overflow:hidden;isolation:isolate}
.flyfish-pptx-embedded .flyfish-pptx-scale-box{position:absolute;inset:0;margin:0}
.flyfish-pptx-static,.flyfish-pptx-static *{pointer-events:none!important;user-select:none}
.flyfish-pptx-presentation .flyfish-pptx-scale-box{position:absolute;inset:0;width:100%;height:100%;margin:0}
.flyfish-pptx-presentation .flyfish-pptx-thumbnail{display:none}
.flyfish-pptx-content.is-presenting{will-change:auto}
.flyfish-pptx-content.is-presenting.has-fitted-slots{height:var(--pptx-stage-height)}
.flyfish-pptx-content.is-presenting > .flyfish-pptx-slide-slot{display:none;min-height:0}
.flyfish-pptx-content.is-presenting > .flyfish-pptx-slide-slot.is-active-slide{display:flow-root}
.flyfish-pptx-content.is-presenting.has-fitted-slots > .flyfish-pptx-slide-slot{height:var(--pptx-stage-height);min-height:0!important;overflow:hidden}
/* A surface can be decoded before the first layout frame. Fit it with the slide, including after rotation. */
.flyfish-pptx-content.is-presenting.has-fitted-slots > .flyfish-pptx-slide-slot > .slide,
.flyfish-pptx-content.is-presenting.has-fitted-slots [data-pptx-surface]{transform:scale(var(--pptx-slide-scale));transform-origin:top left}
.flyfish-pptx-content.is-presenting > .slide{display:none}
.flyfish-pptx-content.is-presenting > .slide.is-active-slide{display:block}
.flyfish-pptx-content.is-presenting .slide{margin:0!important;box-shadow:none}
.flyfish-pptx-content.is-presenting .slide[data-pptx-floating-content]{background:transparent!important}
.flyfish-pptx-content.is-presenting .slide[data-pptx-folding]{visibility:hidden!important}
.flyfish-pptx-content.is-presenting [data-pptx-model-playing]{visibility:hidden!important}
.flyfish-pptx-content.is-presenting .slide-background canvas[data-pptx-backdrop] + svg.drawing{display:none!important}
.flyfish-pptx-content.is-presenting [data-pptx-model-active]{overflow:visible!important}
.flyfish-pptx-content.is-presenting [data-pptx-model-active] > :is(img,svg){visibility:hidden!important}
.flyfish-pptx-content.is-presenting [data-pptx-video-poster] + video{display:none!important}
@supports (-webkit-touch-callout:none){
  /* Siblings paint in slide order. Keep the video layer stable on forward
     fades; on a reverse jump the earlier slot must still paint above its peer. */
  .flyfish-pptx-content.is-presenting.has-fitted-slots > .flyfish-pptx-slide-slot:is(.is-active-slide,.is-transition-outgoing):has(video[data-pptx-media-id]){will-change:opacity}
  .flyfish-pptx-content.is-presenting.has-fitted-slots > .is-active-slide:has(video[data-pptx-media-id]):not(:has(~ .is-transition-outgoing)){z-index:0}
  /* Keep WebKit's native controls in the video box during poster handoff.
     An inert, outgoing clip needs its last video frame, not the pause UI. */
  .flyfish-pptx-content.is-presenting.has-fitted-slots .block:has(> video[data-pptx-media-id]){contain:strict}
  .flyfish-pptx-content.is-presenting.has-fitted-slots .block > video[data-pptx-media-id]{
    --media-scale:min(1,var(--pptx-slide-scale));width:calc(100% * var(--media-scale))!important;height:calc(100% * var(--media-scale))!important;
    transform:scale(calc(1 / var(--media-scale)));transform-origin:top left
  }
  /* Keep the scaled video composited while WebKit pauses it. Release the
     hint with the outgoing slide, including interrupted transitions. */
  .flyfish-pptx-content.is-presenting.has-fitted-slots > .is-transition-outgoing video[data-pptx-media-id]{will-change:transform}
  .flyfish-pptx-content.is-presenting .is-transition-outgoing video[data-pptx-media-id]::-webkit-media-controls{opacity:0!important;pointer-events:none!important}
}
.flyfish-pptx-content:not(.is-presenting) [data-pptx-static-hidden],.flyfish-pptx-content.flyfish-pptx-static [data-pptx-static-hidden],.flyfish-pptx-content.is-presenting [data-pptx-playback-hidden]{visibility:hidden!important;pointer-events:none}
.flyfish-pptx-content.is-presenting > .is-active-slide{position:relative;z-index:1}
.flyfish-pptx-content.is-presenting > [data-pptx-gallery]{-webkit-box-reflect:below 1px linear-gradient(transparent 76%,rgba(0,0,0,.68))}
.flyfish-pptx-content.is-presenting > :is(.slide,.flyfish-pptx-slide-slot).is-transition-outgoing{display:block;position:absolute;top:0;left:0;z-index:0;pointer-events:none}
.flyfish-pptx-content.is-presenting.has-fitted-slots > .flyfish-pptx-slide-slot:is(.is-active-slide,.is-transition-outgoing){display:flow-root;position:absolute;top:0;left:0;isolation:isolate;contain:layout paint}
.flyfish-pptx-presentation-counter{position:absolute;right:18px;bottom:14px;padding:5px 12px;border-radius:999px;background:rgba(255,255,255,.14);color:#fff;font:13px/1.4 system-ui,sans-serif;letter-spacing:.02em;pointer-events:none}
.flyfish-pptx-presentation-hint{position:absolute;left:18px;bottom:14px;color:rgba(255,255,255,.55);font:12px/1.4 system-ui,sans-serif;pointer-events:none}
.flyfish-pptx-presentation-hint[hidden]{display:none}
.flyfish-pptx-presentation-exit{position:absolute;top:14px;right:14px;width:34px;height:34px;padding:0;border:0;border-radius:999px;background:rgba(255,255,255,.14);color:#fff;font-size:15px;line-height:1;cursor:pointer}
.flyfish-pptx-presentation-exit:hover{background:rgba(255,255,255,.26)}
.flyfish-pptx-presentation-exit:focus-visible{outline:2px solid #fff;outline-offset:2px}
`;

const PPTX_STYLE_ID = 'flyfish-pptx-native-style';

export const ensurePptxViewerStyles = (
  documentRef: Document,
  root: Document | ShadowRoot = documentRef
) => {
  if (root instanceof Document && root.getElementById(PPTX_STYLE_ID)) {
    return;
  }
  if (!(root instanceof Document) && root.querySelector(`#${PPTX_STYLE_ID}`)) {
    return;
  }

  const style = documentRef.createElement('style');
  style.id = PPTX_STYLE_ID;
  style.textContent = pptxViewerCss;
  if (root instanceof Document) {
    (root.head || root.documentElement).appendChild(style);
    return;
  }
  root.appendChild(style);
};
