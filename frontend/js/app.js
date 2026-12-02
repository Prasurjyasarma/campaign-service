const briefForm = document.getElementById('brief-form');
const briefInput = document.getElementById('brief-input');
const modeSelect = document.getElementById('mode-select');
const buildStatusEl = document.getElementById('build-status');
const draftsSection = document.getElementById('drafts-section');
const draftsContainer = document.getElementById('drafts-container');
const campaignsHistorySection = document.getElementById('campaigns-history-section');
const campaignsHistoryContainer = document.getElementById('campaigns-history-container');
const launchModal = document.getElementById('launch-modal');
const launchModalBody = document.getElementById('launch-modal-body');
const closeModalBtn = document.getElementById('close-modal-btn');

closeModalBtn.addEventListener('click', () => launchModal.close());
loadCampaignHistory();

briefForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  draftsSection.classList.add('hidden');
  draftsContainer.innerHTML = '';

  const brief = briefInput.value.trim();
  const mode = modeSelect.value;

  setBuildStatus(`Submitting brief (mode: ${mode})...`, '');

  try {
    const res = await fetch('/api/builds', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brandId: 'northside-noodle',
        brief,
        extractionOptions: { mode },
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setBuildStatus(`Error: ${data.message || 'Failed to submit brief'}`, 'error');
      return;
    }

    setBuildStatus(`Build ${data.build.id} is ${data.build.status}...`, '');
    await pollBuild(data.build.id);
  } catch (err) {
    setBuildStatus(`Request failed: ${err.message}`, 'error');
  }
});

async function pollBuild(buildId) {
  for (let i = 0; i < 60; i++) {
    const res = await fetch(`/api/builds/${buildId}`);
    const data = await res.json();
    const build = data.build;

    if (build.status === 'completed') {
      setBuildStatus(`Build ${build.id} completed.`, 'success');
      await loadDrafts(build.id);
      return;
    }
    if (build.status === 'failed') {
      setBuildStatus(`Build ${build.id} failed: ${build.error}`, 'error');
      return;
    }

    setBuildStatus(`Build ${build.id} is processing...`, '');
    await new Promise((r) => setTimeout(r, 500));
  }
  setBuildStatus('Build polling timed out.', 'error');
}

async function loadDrafts(buildId) {
  const res = await fetch(`/api/builds/${buildId}/drafts`);
  const data = await res.json();
  renderDrafts(data.drafts, data.combinedSummary);
  draftsSection.classList.remove('hidden');
}

function renderDrafts(drafts, combinedSummary) {
  draftsContainer.innerHTML = '';

  if (combinedSummary) {
    const summaryCard = document.createElement('div');
    summaryCard.className = 'card';
    const conflictHtml = combinedSummary.hasConflict
      ? `<div class="status-box warning"><strong>Combined Budget Conflict:</strong> ${combinedSummary.conflictReason}</div>`
      : '';
    summaryCard.innerHTML = `
      <h3>Combined Campaign Summary (Both) <small>${combinedSummary.campaignMonth}</small></h3>
      <div class="grid">
        <div class="metric"><strong>Total Max Reserved:</strong> $${combinedSummary.totalMaxReserved}</div>
        <div class="metric"><strong>Total Expected Spend:</strong> $${combinedSummary.totalExpectedSpend}</div>
        <div class="metric"><strong>Remaining ${combinedSummary.campaignMonth} Budget:</strong> $${combinedSummary.remainingBudgetAfterMaxReserved} (of $${combinedSummary.availableMonthlyBudget})</div>
        <div class="metric"><strong>Combined Goals:</strong> ${combinedSummary.totalGoals.adVideos} / ${combinedSummary.totalGoals.monthlyTargets.adVideos} adVideos, ${combinedSummary.totalGoals.storeVisits} / ${combinedSummary.totalGoals.monthlyTargets.storeVisits} storeVisits</div>
      </div>
      ${conflictHtml}
      <div class="row" style="margin-top: 1rem;">
        <button type="button" id="launch-both-btn">Launch Both Campaigns</button>
      </div>
    `;
    draftsContainer.appendChild(summaryCard);

    document.getElementById('launch-both-btn').addEventListener('click', () => {
      void launchBothDrafts(drafts);
    });
  }
  for (const draft of drafts) {
    const card = document.createElement('div');
    card.className = 'card';
    card.id = `draft-${draft.id}`;

    const validationHtml = renderValidation(draft.validationResults);
    const assumptionsHtml = draft.assumptions.length
      ? `<ul>${draft.assumptions
          .map(
            (a) =>
              `<li><strong>${a.field}</strong> = ${a.value} (${a.confirmed ? 'Confirmed' : 'Unconfirmed'}): ${a.reason}</li>`,
          )
          .join('')}</ul>`
      : '<p>No unconfirmed assumptions.</p>';

    const budget = draft.budgetCalculation;
    const conflictHtml = budget.hasConflict
      ? `<div class="status-box warning">
           <strong>Budget Conflict:</strong> ${budget.conflictReason}
           <ul>${budget.options.map((o) => `<li>${o.description}</li>`).join('')}</ul>
         </div>`
      : '';

    card.innerHTML = `
      <h3>${draft.title} <small>(${draft.status})</small></h3>
      <div class="grid">
        <div class="metric"><strong>Type:</strong> ${draft.campaignType} / ${draft.creatorType}</div>
        <div class="metric"><strong>Deliverables:</strong> ${draft.deliverables}</div>
        <div class="metric"><strong>Pay / Creator:</strong> $${draft.payPerCreator}</div>
        <div class="metric"><strong>Turnaround:</strong> ${draft.turnaroundDays} days</div>
        <div class="metric"><strong>Dates:</strong> ${draft.campaignStartDate} to ${draft.campaignEndDate}</div>
        <div class="metric"><strong>Max Reserved:</strong> $${budget.maxReserved} | <strong>Expected Spend:</strong> $${budget.expectedSpend}</div>
        <div class="metric"><strong>Remaining ${budget.campaignMonth} Budget:</strong> $${budget.remainingBudgetAfterMaxReserved} (of $${budget.availableMonthlyBudget})</div>
        <div class="metric"><strong>Goals:</strong> ${draft.goalContribution.adVideos} adVideos, ${draft.goalContribution.storeVisits} storeVisits</div>
      </div>

      <p><strong>Creative Guidelines:</strong> ${draft.creativeGuidelines.join(' ')}</p>
      <p><strong>Exact CTA:</strong> "${draft.cta}"</p>

      ${conflictHtml}
      ${validationHtml}

      <details>
        <summary>Assumptions &amp; Provenance</summary>
        <h4>Assumptions</h4>
        ${assumptionsHtml}
        <h4>Provenance</h4>
        <ul>${draft.provenance.map((p) => `<li><strong>${p.field}</strong> (${p.source}): ${p.detail}</li>`).join('')}</ul>
      </details>

      <div class="row" style="margin-top: 1rem;">
        <label>Spots: <input type="number" min="0" value="${draft.spots}" id="spots-${draft.id}" style="width: 70px; padding: 0.35rem;" /></label>
        <button type="button" class="secondary" onclick="previewDraft('${draft.id}', false)">Preview &amp; Recalculate</button>
        <button type="button" onclick="previewDraft('${draft.id}', true)">Approve Draft</button>
        <button type="button" onclick="launchDraft('${draft.id}', ${draft.spots})">Launch Campaign</button>
      </div>
    `;

    draftsContainer.appendChild(card);
  }
}

function renderValidation(validation) {
  if (validation.valid && validation.warnings.length === 0) {
    return '<div class="status-box success">Validation passed.</div>';
  }
  const errors = validation.errors.map((e) => `<li>[Error] ${e.message}</li>`).join('');
  const warnings = validation.warnings.map((w) => `<li>[Warning] ${w.message}</li>`).join('');
  const cls = validation.valid ? 'warning' : 'error';
  return `<div class="status-box ${cls}"><ul>${errors}${warnings}</ul></div>`;
}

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

  // Re-fetch all drafts for this build to keep UI in sync
  await loadDrafts(data.draft.buildId);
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
    <div class="status-box success" style="margin-top: 0;">
      <strong>Title:</strong> ${data.campaign.campaignSnapshot.title}<br/>
      <strong>Campaign ID:</strong> ${data.campaign.id}<br/>
      <strong>Draft ID:</strong> ${data.campaign.draftId}<br/>
      <strong>Spots:</strong> ${data.campaign.campaignSnapshot.spots}<br/>
      <strong>Launched At:</strong> ${data.campaign.launchedAt}<br/>
      <strong>Already Launched:</strong> ${data.alreadyLaunched}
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
    <div class="status-box success" style="margin-top: 0.5rem;">
      <strong>Title:</strong> ${c.campaignSnapshot.title}<br/>
      <strong>Campaign ID:</strong> ${c.id}<br/>
      <strong>Spots:</strong> ${c.campaignSnapshot.spots}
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
    if (!data.campaigns || data.campaigns.length === 0) {
      campaignsHistorySection.classList.add('hidden');
      return;
    }
    campaignsHistorySection.classList.remove('hidden');
    campaignsHistoryContainer.innerHTML = data.campaigns
      .map(
        (c) => `
      <div class="metric" style="margin-bottom: 0.5rem;">
        <strong>${c.campaignSnapshot.title}</strong> — ${c.campaignSnapshot.spots} spot(s) |
        Max Reserved: $${c.campaignSnapshot.budgetCalculation.maxReserved} |
        Launched: ${c.launchedAt} (ID: <code>${c.id}</code>)
      </div>`,
      )
      .join('');
  } catch {
    // ignore background history load errors
  }
}

function setBuildStatus(message, type) {
  buildStatusEl.textContent = message;
  buildStatusEl.className = `status-box ${type}`.trim();
  buildStatusEl.classList.remove('hidden');
}
