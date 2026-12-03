const briefForm = document.getElementById('brief-form');
const briefInput = document.getElementById('brief-input');
const modeSelect = document.getElementById('mode-select');
const buildStatusEl = document.getElementById('build-status');
const draftsSection = document.getElementById('drafts-section');
const draftsContainer = document.getElementById('drafts-container');
const campaignsHistoryContainer = document.getElementById('campaigns-history-container');
const historySidebar = document.getElementById('history-sidebar');
const toggleHistoryBtn = document.getElementById('toggle-history-btn');
const closeHistoryBtn = document.getElementById('close-history-btn');
const historyBackdrop = document.getElementById('history-backdrop');
const historyCountBadge = document.getElementById('history-count-badge');
const launchModal = document.getElementById('launch-modal');
const launchModalBody = document.getElementById('launch-modal-body');
const closeModalBtn = document.getElementById('close-modal-btn');
const toggleProfileBtn = document.getElementById('toggle-profile-btn');
const brandProfilePanel = document.getElementById('brand-profile-panel');

toggleProfileBtn.addEventListener('click', () => {
  brandProfilePanel.classList.toggle('hidden');
});

toggleHistoryBtn.addEventListener('click', () => {
  historySidebar.classList.remove('hidden');
});

closeHistoryBtn.addEventListener('click', () => {
  historySidebar.classList.add('hidden');
});

historyBackdrop.addEventListener('click', () => {
  historySidebar.classList.add('hidden');
});

closeModalBtn.addEventListener('click', () => launchModal.close());
loadCampaignHistory();

briefForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  draftsSection.classList.add('hidden');
  draftsContainer.innerHTML = '';

  const brief = briefInput.value.trim();
  const mode = modeSelect.value;

  const submitBtn = briefForm.querySelector('button[type="submit"]');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.classList.add('opacity-50', 'cursor-not-allowed');
  }

  setBuildStatus(`Submitting brief (mode: ${mode})...`, 'info');

  try {
    const res = await fetch('/api/builds', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({
        brandId: 'northside-noodle',
        brief,
        extractionOptions: { mode },
      }),
    });
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.classList.remove('opacity-50', 'cursor-not-allowed');
    }
    const data = await res.json();
    if (!res.ok) {
      setBuildStatus(`Error: ${data.message || 'Failed to submit brief'}`, 'error');
      return;
    }

    setBuildStatus(`Build ${data.build.id} is ${data.build.status}...`, 'info');
    await pollBuild(data.build.id);
  } catch (err) {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.classList.remove('opacity-50', 'cursor-not-allowed');
    }
    setBuildStatus(`Request failed: ${err.message}`, 'error');
  }
});

async function pollBuild(buildId) {
  for (let i = 0; i < 60; i++) {
    const res = await fetch(`/api/builds/${buildId}`);
    const data = await res.json();
    const build = data.build;

    if (build.status === 'completed') {
      if (build.error) {
        setBuildStatus(
          `Build ${build.id} completed. Note: Since it is in conflict with the closure time, cannot create In-Store campaign. (${build.error})`,
          'info',
        );
      } else {
        setBuildStatus(`Build ${build.id} completed.`, 'success');
      }
      await loadDrafts(build.id);
      return;
    }
    if (build.status === 'failed') {
      setBuildStatus(`Build ${build.id} failed: ${build.error}`, 'error');
      return;
    }

    setBuildStatus(`Build ${build.id} is processing...`, 'info');
    await new Promise((r) => setTimeout(r, 500));
  }
  setBuildStatus('Build polling timed out.', 'error');
}

async function loadDrafts(buildId) {
  window.currentBuildId = buildId;
  const res = await fetch(`/api/builds/${buildId}/drafts`);
  const data = await res.json();
  renderDrafts(data.drafts, data.combinedSummary);
  draftsSection.classList.remove('hidden');
}

let cachedBrandProfile = null;
async function getBrandProfile(brandId = 'northside-noodle') {
  if (cachedBrandProfile && cachedBrandProfile.brandId === brandId) {
    return cachedBrandProfile;
  }
  try {
    const res = await fetch(`/api/profiles/${brandId}`);
    if (res.ok) {
      cachedBrandProfile = await res.json();
      return cachedBrandProfile;
    }
  } catch {
    // ignore
  }
  return null;
}

function formatOpeningHours(openingHours) {
  if (!openingHours || Object.keys(openingHours).length === 0) {
    return null;
  }
  return Object.entries(openingHours)
    .map(([day, span]) => {
      const label = day.charAt(0).toUpperCase() + day.slice(1);
      const val = Array.isArray(span) ? (span.length > 0 ? span.join(', ') : 'Closed') : span;
      return `${label}: ${val}`;
    })
    .join(' · ');
}

function renderLocationCard(loc) {
  const formatted = formatOpeningHours(loc.openingHours);
  if (!formatted) {
    return `
      <div class="bg-amber-50/60 p-2.5 rounded-lg border border-amber-200">
        <div class="font-semibold text-slate-900">${loc.name} <span class="text-xs font-normal text-slate-400">(${loc.id})</span></div>
        <div class="text-xs text-amber-800 mt-1">Open hours not set &mdash; please provide open hours before launching.</div>
      </div>`;
  }
  return `
    <div class="bg-white p-2.5 rounded-lg border border-slate-200/80">
      <div class="font-semibold text-slate-900">${loc.name} <span class="text-xs font-normal text-slate-400">(${loc.id})</span></div>
      <div class="text-xs text-slate-600 mt-1">${formatted}</div>
    </div>`;
}

async function renderDrafts(drafts, combinedSummary) {
  const firstBudget = drafts?.[0]?.budgetCalculation;
  if (firstBudget) {
    const commitmentsEl = document.getElementById('profileCommitmentsValue');
    const availableLabelEl = document.getElementById('profileAvailableLabel');
    const availableValueEl = document.getElementById('profileAvailableValue');
    if (commitmentsEl) {
      commitmentsEl.textContent =
        firstBudget.existingCommitments === null
          ? 'Unknown'
          : `$${firstBudget.existingCommitments.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    }
    if (availableLabelEl) {
      availableLabelEl.textContent = `Available (${firstBudget.campaignMonth})`;
    }
    if (availableValueEl) {
      availableValueEl.textContent = `$${firstBudget.availableMonthlyBudget.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    }
    const headerBrandEl = document.getElementById('headerBrandSubtitle');
    if (headerBrandEl) {
      headerBrandEl.textContent = `Brand: Northside Noodle (${firstBudget.campaignMonth})`;
    }
    const headerCashEl = document.getElementById('headerCashSummary');
    if (headerCashEl) {
      const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const monthIdx = Number(firstBudget.campaignMonth.split('-')[1]) - 1;
      const monthLabel = monthNames[monthIdx] || firstBudget.campaignMonth;
      headerCashEl.innerHTML = `${monthLabel} Cash: <strong class="text-slate-900">$${firstBudget.availableMonthlyBudget.toLocaleString('en-US')}</strong> avail`;
    }
  }
  draftsContainer.innerHTML = '';

  const inStoreDraft = drafts.find((d) => d.campaignType === 'in_store' || d.campaignType === 'in-store');
  const mentionedLocations = inStoreDraft
    ? [...new Set(
        (inStoreDraft.provenance || [])
          .filter((p) => p.field === 'locationName' && p.source === 'brand_brief')
          .map((p) => p.detail),
      )]
    : [];
  const locationMentioned = mentionedLocations.length === 1;
  const locationNoteEl = document.getElementById('build-location-note');
  if (locationNoteEl) {
    if (inStoreDraft && mentionedLocations.length === 0) {
      locationNoteEl.className = 'mt-3 p-3.5 rounded-xl text-sm border bg-amber-50 border-amber-200 text-amber-900';
      locationNoteEl.innerHTML = '<strong>Location Defaulted:</strong> Location was not mentioned in the brief; defaulted to all brand locations.';
    } else if (inStoreDraft && mentionedLocations.length > 1) {
      locationNoteEl.className = 'mt-3 p-3.5 rounded-xl text-sm border bg-amber-50 border-amber-200 text-amber-900';
      locationNoteEl.innerHTML = `<strong>Multiple Locations:</strong> Multiple locations mentioned in the brief (${mentionedLocations.join(', ')}).`;
    } else {
      locationNoteEl.className = 'hidden mt-3 p-3.5 rounded-xl text-sm border bg-amber-50 border-amber-200 text-amber-900';
      locationNoteEl.innerHTML = '';
    }
  }

  const brandProfile = await getBrandProfile('northside-noodle');
  const dbLocations = brandProfile?.locations || [];
  const locationsToRender = locationMentioned
    ? dbLocations.filter((l) => l.name.toLowerCase() === (inStoreDraft?.locationName || '').toLowerCase())
    : dbLocations;
  const locationsHtml = locationsToRender.map(renderLocationCard).join('');

  if (combinedSummary && drafts.length >= 2) {
    const summaryCard = document.createElement('div');
    summaryCard.className = 'bg-white rounded-2xl border border-indigo-200 shadow-sm p-6';
    const isHardExceeded = combinedSummary.totalMaxReserved > combinedSummary.availableMonthlyBudget;
    const conflictStyle = isHardExceeded
      ? 'bg-rose-50 border-rose-200 text-rose-900'
      : 'bg-amber-50 border-amber-200 text-amber-900';
    const conflictEl = document.getElementById('build-budget-conflict');
    if (conflictEl) {
      if (combinedSummary.hasConflict) {
        conflictEl.className = `mt-4 p-3.5 rounded-xl text-sm border ${conflictStyle}`;
        conflictEl.innerHTML = `<strong>Combined Budget Conflict:</strong> ${combinedSummary.conflictReason}`;
      } else {
        conflictEl.className = 'hidden mt-4 p-3.5 rounded-xl text-sm border';
        conflictEl.innerHTML = '';
      }
    }
    const allApproved = drafts.every((d) => d.status === 'approved');
    summaryCard.innerHTML = `
      <div class="flex items-center justify-between gap-2 mb-4">
        <h3 class="text-base font-bold text-slate-900">Combined Campaign Summary (Both)</h3>
        <span class="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">${combinedSummary.campaignMonth}</span>
      </div>
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div class="bg-slate-50 p-3 rounded-xl border border-slate-200/80 text-sm"><div class="text-xs text-slate-500">Total Max Reserved</div><div class="font-bold text-slate-900 mt-0.5">$${combinedSummary.totalMaxReserved}</div></div>
        <div class="bg-slate-50 p-3 rounded-xl border border-slate-200/80 text-sm"><div class="text-xs text-slate-500">Total Expected Spend</div><div class="font-bold text-slate-900 mt-0.5">$${combinedSummary.totalExpectedSpend}</div></div>
        <div class="bg-slate-50 p-3 rounded-xl border border-slate-200/80 text-sm"><div class="text-xs text-slate-500">Remaining ${combinedSummary.campaignMonth}</div><div class="font-bold text-slate-900 mt-0.5">$${combinedSummary.remainingBudgetAfterMaxReserved} <span class="text-xs font-normal text-slate-500">/ $${combinedSummary.availableMonthlyBudget}</span></div></div>
        <div class="bg-slate-50 p-3 rounded-xl border border-slate-200/80 text-sm"><div class="text-xs text-slate-500">Combined Goals</div><div class="font-bold text-slate-900 mt-0.5">${combinedSummary.totalGoals.adVideos}/${combinedSummary.totalGoals.monthlyTargets.adVideos} vids, ${combinedSummary.totalGoals.storeVisits}/${combinedSummary.totalGoals.monthlyTargets.storeVisits} visits</div></div>
      </div>
      <div class="bg-slate-50 p-3.5 rounded-xl border border-slate-200/80 text-sm mt-3">
        <div class="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Locations &amp; Open Hours</div>
        <div class="grid grid-cols-1 ${locationMentioned ? 'md:grid-cols-1' : 'md:grid-cols-2'} gap-3">
          ${locationsHtml}
        </div>
      </div>
      <div class="mt-4 pt-4 border-t border-slate-100 flex flex-wrap items-center gap-3">
        <label class="text-xs font-semibold text-slate-600 flex items-center gap-2">
          Spot In-Store:
          <input type="number" min="0" value="${drafts[0]?.spots ?? 1}" id="combined-instore-spots" class="w-20 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm text-slate-900" />
        </label>
        <label class="text-xs font-semibold text-slate-600 flex items-center gap-2">
          Spot Ship-to-Home:
          <input type="number" min="0" value="${drafts[1]?.spots ?? 1}" id="combined-ship-spots" class="w-20 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm text-slate-900" />
        </label>
        <button type="button" id="apply-combined-btn" class="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold transition">Apply &amp; Recalculate</button>
        <button type="button" id="apply-split-btn" class="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold transition">Equal Split ($${combinedSummary.availableMonthlyBudget} max)</button>
        <button type="button" id="approve-both-btn" class="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold transition">Approve Both Drafts</button>
        <button type="button" id="launch-both-btn" ${!allApproved ? 'disabled' : ''} class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm transition ${!allApproved ? 'opacity-50 cursor-not-allowed' : ''}">Launch Both Campaigns</button>
      </div>
    `;
    draftsContainer.appendChild(summaryCard);

    document.getElementById('apply-combined-btn').addEventListener('click', () => {
      const inStoreSpots = Number(document.getElementById('combined-instore-spots').value);
      const shipSpots = Number(document.getElementById('combined-ship-spots').value);
      void applyCombinedSpots(drafts, [inStoreSpots, shipSpots]);
    });

    document.getElementById('apply-split-btn').addEventListener('click', () => {
      const maxEqualPerCampaign = Math.floor(
        combinedSummary.availableMonthlyBudget /
          drafts.reduce((sum, d) => sum + d.payPerCreator, 0),
      );
      void applyCombinedSpots(drafts, [maxEqualPerCampaign, maxEqualPerCampaign]);
    });

    document.getElementById('approve-both-btn').addEventListener('click', () => {
      const inStoreSpots = Number(document.getElementById('combined-instore-spots').value);
      const shipSpots = Number(document.getElementById('combined-ship-spots').value);
      void applyCombinedSpots(drafts, [inStoreSpots, shipSpots], true);
    });

    document.getElementById('launch-both-btn').addEventListener('click', () => {
      void launchBothDrafts(drafts);
    });
  }

  for (const draft of drafts) {
    const card = document.createElement('div');
    card.className = 'bg-white rounded-2xl border border-slate-200 shadow-sm p-6';
    card.id = `draft-${draft.id}`;

    const nonBudgetValidation = {
      ...draft.validationResults,
      errors: (draft.validationResults?.errors || []).filter((e) => e.code !== 'BUDGET_CONFLICT'),
      warnings: (draft.validationResults?.warnings || []).filter((w) => w.code !== 'BUDGET_CONFLICT'),
    };
    const validationHtml = renderValidation(nonBudgetValidation);
    const assumptionsHtml = draft.assumptions.length
      ? `<ul class="list-disc pl-5 space-y-1">${draft.assumptions
          .map(
            (a) =>
              `<li><strong>${a.field}</strong> = ${a.value} (${a.confirmed ? 'Confirmed' : 'Unconfirmed'}): ${a.reason}</li>`,
          )
          .join('')}</ul>`
      : '<p class="text-slate-500">No unconfirmed assumptions.</p>';

    const budget = draft.budgetCalculation;
    const conflictHtml = budget.hasConflict
      ? `<div class="mt-3 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm">
           <strong>Budget Conflict:</strong> ${budget.conflictReason}
           <ul class="list-disc pl-5 mt-1.5 space-y-1">${budget.options.map((o) => `<li>${o.description}</li>`).join('')}</ul>
         </div>`
      : '';

    const statusBadgeClass =
      draft.status === 'launched'
        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
        : draft.status === 'approved'
          ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
          : 'bg-slate-100 text-slate-700 border-slate-200';

    const maxSpotsByBudget = draft.payPerCreator > 0 ? Math.floor(budget.availableMonthlyBudget / draft.payPerCreator) : 0;
    const reqSpots =
      draft.campaignType === 'in-store'
        ? Math.ceil(combinedSummary.totalGoals.monthlyTargets.storeVisits / 0.5)
        : Math.ceil(combinedSummary.totalGoals.monthlyTargets.adVideos / (0.5 * 3));

    card.innerHTML = `
      <div class="flex items-center justify-between gap-2 mb-4">
        <h3 class="text-base font-bold text-slate-900">${draft.title}</h3>
        <span class="px-2.5 py-0.5 rounded-full text-xs font-semibold uppercase border ${statusBadgeClass}">${draft.status}</span>
      </div>

      <div class="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
        <div class="bg-slate-50 p-3 rounded-xl border border-slate-200/80 text-sm"><div class="text-xs text-slate-500">Type</div><div class="font-semibold text-slate-900 mt-0.5">${draft.campaignType} / ${draft.creatorType}</div></div>
        <div class="bg-slate-50 p-3 rounded-xl border border-slate-200/80 text-sm"><div class="text-xs text-slate-500">Deliverables</div><div class="font-semibold text-slate-900 mt-0.5">${draft.deliverables}</div></div>
        <div class="bg-slate-50 p-3 rounded-xl border border-slate-200/80 text-sm"><div class="text-xs text-slate-500">Pay / Creator</div><div class="font-semibold text-slate-900 mt-0.5">$${draft.payPerCreator}</div></div>
        <div class="bg-slate-50 p-3 rounded-xl border border-slate-200/80 text-sm"><div class="text-xs text-slate-500">Turnaround</div><div class="font-semibold text-slate-900 mt-0.5">${draft.turnaroundDays} days</div></div>
        <div class="bg-slate-50 p-3 rounded-xl border border-slate-200/80 text-sm"><div class="text-xs text-slate-500">Dates</div><div class="font-semibold text-slate-900 mt-0.5">${draft.campaignStartDate} to ${draft.campaignEndDate}</div></div>
        <div class="bg-slate-50 p-3 rounded-xl border border-slate-200/80 text-sm"><div class="text-xs text-slate-500">Max Reserved / Expected</div><div class="font-semibold text-slate-900 mt-0.5">$${budget.maxReserved} / $${budget.expectedSpend}</div></div>
        <div class="bg-slate-50 p-3 rounded-xl border border-slate-200/80 text-sm"><div class="text-xs text-slate-500">Remaining ${budget.campaignMonth}</div><div class="font-semibold text-slate-900 mt-0.5">$${budget.remainingBudgetAfterMaxReserved} / $${budget.availableMonthlyBudget}</div></div>
        <div class="bg-slate-50 p-3 rounded-xl border border-slate-200/80 text-sm"><div class="text-xs text-slate-500">Goals</div><div class="font-semibold text-slate-900 mt-0.5">${draft.goalContribution.adVideos} vids, ${draft.goalContribution.storeVisits} visits</div></div>
      </div>

      ${
        draft.campaignType === 'in_store' || draft.campaignType === 'in-store'
          ? `<div class="bg-slate-50 p-3.5 rounded-xl border border-slate-200/80 text-sm mb-4">
              <div class="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Locations &amp; Open Hours</div>
              <div class="grid grid-cols-1 ${locationMentioned ? 'md:grid-cols-1' : 'md:grid-cols-2'} gap-3">
                ${locationsHtml}
              </div>
            </div>`
          : ''
      }

      <div class="text-sm text-slate-700 space-y-1">
        <p><strong>Creative Guidelines:</strong> ${draft.creativeGuidelines.join(' ')}</p>
        <p><strong>CTA:</strong> <span class="font-mono text-xs bg-slate-100 px-2 py-0.5 rounded">"${draft.cta}"</span></p>
      </div>

      ${validationHtml}

      <details class="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm">
        <summary class="cursor-pointer font-semibold text-slate-800">Assumptions &amp; Provenance</summary>
        <div class="mt-3 space-y-3 text-xs text-slate-700">
          <div>
            <h4 class="font-semibold text-slate-900 mb-1">Assumptions</h4>
            ${assumptionsHtml}
          </div>
          <div>
            <h4 class="font-semibold text-slate-900 mb-1">Provenance</h4>
            <ul class="list-disc pl-5 space-y-1">${draft.provenance.map((p) => `<li><strong>${p.field}</strong> (${p.source}): ${p.detail}</li>`).join('')}</ul>
          </div>
        </div>
      </details>

      <div class="mt-4 pt-4 border-t border-slate-100 flex flex-wrap items-start justify-between gap-4">
        <label class="text-xs font-semibold text-slate-600 flex items-center gap-2 pt-1">
          Spots:
          <input type="number" min="0" value="${draft.spots}" id="spots-${draft.id}" oninput="handleSpotsInput('${draft.id}', ${draft.spots})" class="w-20 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm text-slate-900" />
        </label>
        <div class="flex-1 min-w-[240px] max-w-md mx-auto">
          <div class="border border-slate-300 rounded-lg overflow-hidden">
            <table class="w-full text-xs text-center border-collapse">
              <thead class="bg-slate-50 text-slate-600 font-semibold">
                <tr>
                  <th class="px-2.5 py-1.5 border-b border-r border-slate-300">Min Spots</th>
                  <th class="px-2.5 py-1.5 border-b border-r border-slate-300">Max Spots (per budget)</th>
                  <th class="px-2.5 py-1.5 border-b border-slate-300">Req Spots (achieve goal)</th>
                </tr>
              </thead>
              <tbody class="bg-white text-slate-900 font-semibold">
                <tr>
                  <td class="px-2.5 py-1.5 border-r border-slate-300">1</td>
                  <td class="px-2.5 py-1.5 border-r border-slate-300">${maxSpotsByBudget}</td>
                  <td class="px-2.5 py-1.5">${reqSpots}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="text-[11px] text-slate-500 mt-1 text-center">Defaults to 1 in case number of spots not mentioned.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2 ml-auto">
          ${
            draft.closureConflict?.hasConflict
              ? `<div class="w-full p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs space-y-1.5 mb-1">
                  <div><strong>Closed Period Overlap (${draft.locationName || draft.locationId || 'Location'}):</strong> ${draft.closureConflict.periods
                    .map((p) => `${p.startDate} to ${p.endDate}${p.reason ? ` (${p.reason})` : ''}`)
                    .join(', ')}</div>
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <label class="flex items-center gap-2 font-medium cursor-pointer">
                      <input type="checkbox" id="ack-closure-${draft.id}" onchange="document.getElementById('approve-btn-${draft.id}').disabled = !this.checked; document.getElementById('approve-btn-${draft.id}').classList.toggle('opacity-50', !this.checked); document.getElementById('approve-btn-${draft.id}').classList.toggle('cursor-not-allowed', !this.checked);" class="rounded border-amber-300 text-amber-600 focus:ring-amber-500" />
                      I acknowledge the closed period
                    </label>
                    <button type="button" onclick="splitDraft('${draft.id}')" class="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold transition">Auto-Split Around Closed Period</button>
                  </div>
                </div>`
              : ''
          }
          ${draft.status !== 'launched' ? `<button type="button" onclick="editDraftById('${draft.id}')" class="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold transition">Edit Draft</button>` : ''}
          <button type="button" onclick="previewDraft('${draft.id}', false)" class="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold transition">Preview &amp; Recalculate</button>
          <button type="button" id="approve-btn-${draft.id}" onclick="previewDraft('${draft.id}', true)" ${draft.closureConflict?.hasConflict ? 'disabled' : ''} class="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold transition ${draft.closureConflict?.hasConflict ? 'opacity-50 cursor-not-allowed' : ''}">Approve Draft</button>
          <button type="button" id="launch-btn-${draft.id}" onclick="launchDraft('${draft.id}', ${draft.spots})" ${draft.status !== 'approved' ? 'disabled' : ''} class="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition ${draft.status !== 'approved' ? 'opacity-50 cursor-not-allowed' : ''}">Launch Campaign</button>
        </div>
      </div>
    `;

    draftsContainer.appendChild(card);
  }
}

function renderValidation(validation) {
  const filteredWarnings = validation.warnings.filter(
    (w) => !w.message.startsWith('Brief states ~'),
  );
  if (validation.valid && filteredWarnings.length === 0) {
    return '<div class="mt-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">Validation passed.</div>';
  }
  const errors = validation.errors.map((e) => `<li>[Error] ${e.message}</li>`).join('');
  const warnings = filteredWarnings.map((w) => `<li>[Warning] ${w.message}</li>`).join('');
  const cls = validation.valid
    ? 'bg-amber-50 border-amber-200 text-amber-900'
    : 'bg-rose-50 border-rose-200 text-rose-900';
  return `<div class="mt-3 p-3 rounded-xl border text-sm ${cls}"><ul class="list-disc pl-5 space-y-1">${errors}${warnings}</ul></div>`;
}

window.splitDraft = async (draftId) => {
  const res = await fetch(`/api/drafts/${draftId}/split`, { method: 'POST' });
  const data = await res.json();
  if (!res.ok) {
    setBuildStatus(`Split failed: ${data.message || 'Unknown error'}`, 'error');
    return;
  }
  if (data.drafts && data.drafts.length > 0) {
    await loadDrafts(data.drafts[0].buildId);
  }
};

window.previewDraft = async (draftId, approve) => {
  const spotsInput = document.getElementById(`spots-${draftId}`);
  const spots = Number(spotsInput.value);

  const res = await fetch(`/api/drafts/${draftId}/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ spots, confirmAssumptions: true, approve }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert(data.message || 'Preview failed');
    return;
  }

  await loadDrafts(data.draft.buildId);
};

async function applyCombinedSpots(drafts, spotValues, approve = false) {
  for (let i = 0; i < drafts.length; i++) {
    const spots = spotValues[i];
    if (!Number.isInteger(spots) || spots < 0) {
      alert('Please enter valid non-negative integer spots.');
      return;
    }

    const res = await fetch(`/api/drafts/${drafts[i].id}/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ spots, confirmAssumptions: true, approve }),
    });
    if (!res.ok) {
      const data = await res.json();
      alert(data.message || 'Preview failed');
      return;
    }
  }

  await loadDrafts(drafts[0].buildId);
}

window.handleSpotsInput = (draftId, savedSpots) => {
  const input = document.getElementById(`spots-${draftId}`);
  const approveBtn = document.getElementById(`approve-btn-${draftId}`);
  const launchBtn = document.getElementById(`launch-btn-${draftId}`);
  const isDirty = Number(input.value) !== Number(savedSpots);

  for (const btn of [approveBtn, launchBtn]) {
    if (!btn) continue;
    btn.disabled = isDirty;
    btn.classList.toggle('opacity-50', isDirty);
    btn.classList.toggle('cursor-not-allowed', isDirty);
  }
};

window.launchDraft = async (draftId, expectedSpots) => {
  const res = await fetch(`/api/drafts/${draftId}/launch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedSpots }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert(`Launch refused: ${data.message}`);
    return;
  }

  launchModalBody.innerHTML = `
    <div class="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm space-y-1">
      <div><strong>Title:</strong> ${data.campaign.campaignSnapshot.title}</div>
      <div><strong>Campaign ID:</strong> <span class="font-mono text-xs">${data.campaign.id}</span></div>
      <div><strong>Draft ID:</strong> <span class="font-mono text-xs">${data.campaign.draftId}</span></div>
      <div><strong>Spots:</strong> ${data.campaign.campaignSnapshot.spots}</div>
      <div><strong>Launched At:</strong> ${data.campaign.launchedAt}</div>
      <div><strong>Already Launched:</strong> ${data.alreadyLaunched}</div>
    </div>
  `;
  launchModal.showModal();
  await loadDrafts(data.campaign.campaignSnapshot.buildId);
  await loadCampaignHistory();
};

async function launchBothDrafts(drafts) {
  const launched = [];
  for (const draft of drafts) {
    const res = await fetch(`/api/drafts/${draft.id}/launch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedSpots: draft.spots }),
    });
    const data = await res.json();
    if (!res.ok) {
      alert(`Launch refused for "${draft.title}": ${data.message}`);
      return;
    }
    launched.push(data.campaign);
  }

  launchModalBody.innerHTML = launched
    .map(
      (c) => `
    <div class="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm space-y-1">
      <div><strong>Title:</strong> ${c.campaignSnapshot.title}</div>
      <div><strong>Campaign ID:</strong> <span class="font-mono text-xs">${c.id}</span></div>
      <div><strong>Spots:</strong> ${c.campaignSnapshot.spots}</div>
    </div>`,
    )
    .join('');
  launchModal.showModal();
  await loadDrafts(drafts[0].buildId);
  await loadCampaignHistory();
}

async function loadCampaignHistory() {
  try {
    const res = await fetch('/api/campaigns');
    if (!res.ok) return;
    const data = await res.json();
    const campaigns = data.campaigns || [];
    historyCountBadge.textContent = String(campaigns.length);

    if (campaigns.length === 0) {
      campaignsHistoryContainer.innerHTML =
        '<p class="text-sm text-slate-500">No campaigns launched yet.</p>';
      return;
    }

    campaignsHistoryContainer.innerHTML = campaigns
      .map((c) => {
        const snap = c.campaignSnapshot;
        const dateRange =
          snap.campaignStartDate && snap.campaignEndDate
            ? `${snap.campaignStartDate} to ${snap.campaignEndDate}`
            : snap.campaignMonth || '';
        const hours = snap.openingHours ? formatOpeningHours(snap.openingHours) : null;
        const conflict = c.closureConflict;
        const conflictHtml =
          conflict && conflict.hasConflict
            ? `<div class="mt-1.5 p-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px]">
                <span class="font-semibold">Closed Period Conflict:</span>
                ${conflict.periods
                  .map(
                    (p) =>
                      `${p.startDate} to ${p.endDate}${p.reason ? ` (${p.reason})` : ''}`,
                  )
                  .join(', ')}
              </div>`
            : '';
        return `
      <div class="p-3.5 rounded-xl bg-slate-50 border ${conflict && conflict.hasConflict ? 'border-amber-300' : 'border-slate-200'} text-sm space-y-1">
        <div class="font-semibold text-slate-900">${snap.title}</div>
        <div class="text-xs text-slate-600">${snap.spots} spot(s) | Max Reserved: $${snap.budgetCalculation.maxReserved}</div>
        ${dateRange ? `<div class="text-xs text-slate-600">Dates: ${dateRange}</div>` : ''}
        ${hours ? `<div class="text-[11px] text-slate-500">Open Hours: ${hours}</div>` : ''}
        ${conflictHtml}
        <div class="text-[11px] font-mono text-slate-400">${c.launchedAt}</div>
        <div class="text-[11px] font-mono text-slate-400 truncate">ID: ${c.id}</div>
      </div>`;
      })
      .join('');
  } catch {
    // ignore background history load errors
  }
}

function setBuildStatus(message, type) {
  const styles = {
    info: 'bg-slate-50 border-slate-200 text-slate-700',
    success: 'bg-emerald-50 border-emerald-200 text-emerald-800',
    error: 'bg-rose-50 border-rose-200 text-rose-800',
  };
  buildStatusEl.textContent = message;
  buildStatusEl.className = `mt-4 p-3.5 rounded-xl text-sm border ${styles[type] || styles.info}`;
  buildStatusEl.classList.remove('hidden');
}

function renderBrandProfilePanel(profile, monthKey) {
  if (!profile) return;
  const activeMonth = monthKey || Object.keys(profile.existingCommitments || {}).sort().pop() || '';
  const commitments = (profile.existingCommitments && profile.existingCommitments[activeMonth]) ?? 0;
  const available = Math.max(0, profile.monthlyCashBudget - commitments);

  const setText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };

  const formatUsd = (n) =>
    Number(n || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

  setText('profileTimezone', `Timezone: ${profile.timezone}`);
  setText('profileBudgetValue', formatUsd(profile.monthlyCashBudget));
  setText('profileCommitmentsValue', formatUsd(commitments));
  setText('profileAvailableLabel', activeMonth ? `Available (${activeMonth})` : 'Available');
  setText('profileAvailableValue', formatUsd(available));
  setText('profileCompletionRateValue', `${Math.round(profile.completionRate * 100)}%`);
  setText('profileAdVideosGoalValue', `${profile.monthlyGoals.adVideos} Videos`);
  setText('profileStoreVisitsGoalValue', `${profile.monthlyGoals.storeVisits} Visits`);
  setText('profileMaxSpotsValue', `${profile.maxSpotsPerCampaign ?? 6} Spots`);

  const closedEntries = (profile.locations || []).flatMap((loc) =>
    (loc.closedPeriods || []).map((cp) => {
      const reason = cp.reason ? ` (${cp.reason})` : '';
      return `${loc.name}: ${cp.startDate} to ${cp.endDate}${reason}`;
    }),
  );
  setText('profileClosedPeriodValue', closedEntries.length > 0 ? closedEntries.join('; ') : 'None');
}

getBrandProfile().then((profile) => renderBrandProfilePanel(profile));

// --- Part 3: Day 2 Edit Draft, Edit Profile & Rebuild Handlers ---
(function initDay2Handlers() {
  const editDraftModal = document.getElementById('edit-draft-modal');
  const closeEditDraftBtn = document.getElementById('close-edit-draft-btn');
  const editDraftForm = document.getElementById('edit-draft-form');

  const editProfileModal = document.getElementById('edit-profile-modal');
  const openEditProfileBtn = document.getElementById('open-edit-profile-btn');
  const closeEditProfileBtn = document.getElementById('close-edit-profile-btn');
  const editProfileForm = document.getElementById('edit-profile-form');

  const rebuildBtn = document.getElementById('rebuild-build-btn');
  const rebuildReportPanel = document.getElementById('rebuild-report-panel');

  if (closeEditDraftBtn && editDraftModal) {
    closeEditDraftBtn.addEventListener('click', () => editDraftModal.close());
  }

  window.editDraftById = async function (draftId) {
    const res = await fetch(`/api/drafts/${draftId}`);
    const data = await res.json();
    if (res.ok && data.draft) {
      window.openEditDraftModal(data.draft);
    }
  };

  window.openEditDraftModal = function (draft) {
    if (!editDraftModal || !draft) return;
    document.getElementById('edit-draft-id').value = draft.id;
    document.getElementById('edit-draft-spots').value = draft.spots;
    document.getElementById('edit-draft-pay').value = draft.payPerCreator;
    document.getElementById('edit-draft-turnaround').value = draft.turnaroundDays;
    document.getElementById('edit-draft-deliverables').value = draft.deliverables;
    editDraftModal.showModal();
  };

  if (editDraftForm) {
    editDraftForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const draftId = document.getElementById('edit-draft-id').value;
      const payload = {
        spots: Number(document.getElementById('edit-draft-spots').value),
        payPerCreator: Number(document.getElementById('edit-draft-pay').value),
        turnaroundDays: Number(document.getElementById('edit-draft-turnaround').value),
        deliverables: document.getElementById('edit-draft-deliverables').value,
      };
      const res = await fetch(`/api/drafts/${draftId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        alert(err.message || 'Failed to update draft');
        return;
      }
      editDraftModal.close();
      if (window.currentBuildId) {
        await loadDrafts(window.currentBuildId);
      }
    });
  }

  if (openEditProfileBtn && editProfileModal) {
    openEditProfileBtn.addEventListener('click', async () => {
      const profile = await getBrandProfile();
      if (!profile) return;
      document.getElementById('edit-profile-budget').value = profile.monthlyCashBudget;
      document.getElementById('edit-profile-commitments').value = profile.existingCommitments?.['2026-12'] ?? 0;
      document.getElementById('edit-profile-instore-pay').value = profile.defaults.in_store.payPerCreator;
      document.getElementById('edit-profile-ship-pay').value = profile.defaults.ship_to_home.payPerCreator;
      document.getElementById('edit-profile-max-spots').value = profile.maxSpotsPerCampaign ?? 6;
      editProfileModal.showModal();
    });
  }

  if (closeEditProfileBtn && editProfileModal) {
    closeEditProfileBtn.addEventListener('click', () => editProfileModal.close());
  }

  if (editProfileForm) {
    editProfileForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const profile = await getBrandProfile();
      if (!profile) return;
      const updated = {
        ...profile,
        monthlyCashBudget: Number(document.getElementById('edit-profile-budget').value),
        maxSpotsPerCampaign: Number(document.getElementById('edit-profile-max-spots').value),
        existingCommitments: {
          ...profile.existingCommitments,
          '2026-12': Number(document.getElementById('edit-profile-commitments').value),
        },
        defaults: {
          ...profile.defaults,
          in_store: {
            ...profile.defaults.in_store,
            payPerCreator: Number(document.getElementById('edit-profile-instore-pay').value),
          },
          ship_to_home: {
            ...profile.defaults.ship_to_home,
            payPerCreator: Number(document.getElementById('edit-profile-ship-pay').value),
          },
        },
      };
      const res = await fetch(`/api/profiles/${profile.brandId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
      });
      if (!res.ok) {
        alert('Failed to update profile');
        return;
      }
      cachedBrandProfile = await res.json();
      renderBrandProfilePanel(cachedBrandProfile);
      editProfileModal.close();
    });
  }

  if (rebuildBtn) {
    rebuildBtn.addEventListener('click', async () => {
      if (!window.currentBuildId) return;
      const res = await fetch(`/api/builds/${window.currentBuildId}/rebuild`, { method: 'POST' });
      const report = await res.json();
      if (!res.ok) {
        alert(report.message || 'Rebuild failed');
        return;
      }
      if (rebuildReportPanel) {
        const changes = report.draftReports
          .flatMap((r) => r.changedFields.map((c) => `<li><strong>${r.title}</strong>: ${c.field} (${c.oldValue} → ${c.newValue}) — ${c.reason}</li>`))
          .join('');
        const blockers = report.blockers
          .map((b) => `<li class="text-rose-700">Blocker [${b.code}]: ${b.message}</li>`)
          .join('');
        rebuildReportPanel.innerHTML = `
          <div class="font-semibold text-indigo-900">Rebuild Complete</div>
          ${changes ? `<ul class="list-disc pl-5 text-xs text-slate-700">${changes}</ul>` : '<p class="text-xs text-slate-600">No field values changed.</p>'}
          ${blockers ? `<ul class="list-disc pl-5 text-xs">${blockers}</ul>` : ''}
        `;
        rebuildReportPanel.classList.remove('hidden');
      }
      await loadDrafts(window.currentBuildId);
    });
  }
})();
