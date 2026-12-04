'use strict';

const byId = id => document.getElementById(id);
const toolbar = document.querySelector('.demo-toolbar');
const scenario = byId('scenario');
const draftPanel = byId('draft-panel');
const draft = byId('draft');
const queueState = byId('queue-state');
const crmState = byId('crm-state');
const crmRecord = byId('crm-record');
const nextAction = byId('next-action');
const recordReply = byId('record-reply');
const retry = byId('retry');
const activity = byId('activity');
const status = byId('demo-status');
let activeScenario;
let approvedReply;

function log(message) {
  const entry = document.createElement('li');
  entry.textContent = message;
  activity.append(entry);
}

function writeRecord(reply, action) {
  crmRecord.hidden = false;
  crmState.textContent = 'One record in the mock CRM.';
  nextAction.textContent = action;
  recordReply.textContent = reply;
}

byId('run-case').addEventListener('click', () => {
  activeScenario = scenario.value;
  approvedReply = '';
  draftPanel.hidden = true;
  retry.hidden = true;
  crmRecord.hidden = true;
  crmState.textContent = 'No record written.';
  activity.replaceChildren();

  log('Website form → received DEMO-1042.');
  if (activeScenario === 'duplicate') {
    queueState.textContent = 'No new approval requested.';
    writeRecord('Pending staff approval', 'Review the existing inquiry.');
    log('Duplicate check → DEMO-1042 already exists. Kept its record and task.');
    status.textContent = 'Duplicate stopped. One CRM record and no additional approval task.';
    return;
  }

  log('Intake check → system type missing. Availability requires staff confirmation.');
  log('Approval queue → assigned one reply draft to the service coordinator.');
  queueState.textContent = 'Waiting for staff approval.';
  draft.value = 'Hi Jordan, thanks for reaching out. What type of HVAC system are you replacing? Once we have that detail, our team can confirm the next step and check availability.';
  draftPanel.hidden = false;
  status.textContent = 'Draft ready to review. Approval is required before the workflow continues.';
});

function completeWrite() {
  writeRecord(approvedReply, 'Wait for customer to confirm system type.');
  log('CRM write → saved approved reply and next action to DEMO-1042.');
  retry.hidden = true;
  status.textContent = 'Mock write complete. One record updated. No message was sent.';
  status.focus();
}

byId('approve').addEventListener('click', () => {
  if (draftPanel.hidden) return;
  draft.setCustomValidity(draft.value.trim() ? '' : 'Enter a reply before approving.');
  if (!draft.reportValidity()) return;
  approvedReply = draft.value.trim();
  draftPanel.hidden = true;
  queueState.textContent = 'Approved by the service coordinator in this simulation.';
  log('Staff approval → captured the reviewed reply.');
  if (activeScenario === 'failure') {
    crmState.textContent = 'Write failed. Service coordinator owns the retry.';
    log('CRM write → simulated outage. Preserved the approved reply for retry.');
    retry.hidden = false;
    status.textContent = 'CRM unavailable. The approved reply is queued for retry.';
    retry.focus();
    return;
  }
  completeWrite();
});

retry.addEventListener('click', () => {
  if (retry.hidden) return;
  log('Service coordinator → retried the write using the original request ID.');
  completeWrite();
});

toolbar.hidden = false;
