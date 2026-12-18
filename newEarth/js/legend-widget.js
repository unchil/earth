import { buildLegendModel } from './flow-config.js';

export function renderFlowLegend(containerEl, flowType = 'air', unitIndex = 0) {
    if (!containerEl) return;
    const legend = buildLegendModel(flowType, unitIndex);

    const tickHtml = legend.ticks
        .map(
            (t) => `
            <span style="left:${t.percent}%; transform:translateX(-50%); position:absolute; font-size:10px; color:#cbd5e1;">
                ${t.value}
            </span>`
        )
        .join('');

    containerEl.innerHTML = `
        <div style="min-width:260px; max-width:340px; padding:12px 14px; border-radius:8px; background:rgba(15,23,42,0.88); color:#e2e8f0; border:1px solid rgba(148,163,184,0.25);">
            <div style="display:flex; justify-content:space-between; align-items:baseline; margin-bottom:4px;">
                <strong>${legend.title}</strong>
                <span style="font-size:11px; color:#94a3b8;">${legend.unitLabel} · style: ${legend.particles.style}</span>
            </div>
            <p style="margin:0 0 10px; font-size:12px; line-height:1.4; color:#cbd5e1;">
                ${legend.summary}
            </p>
            <div style="height:10px; border-radius:999px; background:${legend.cssGradient}; margin-bottom:16px;"></div>
            <div style="position:relative; height:14px;">
                ${tickHtml}
            </div>
        </div>
    `;
}
