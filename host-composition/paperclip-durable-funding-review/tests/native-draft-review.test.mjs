import test from 'node:test';import assert from 'node:assert/strict';
import {editorialDraftHash,selectDraftReviewAdmission,editorialRequestKey,validateEditorialResult,hasCompleteDraftRead,editorialTextPage} from '../transport/native/native-draft-review.mjs';
test('editorial identity is exact bytes, not revision churn',()=>{assert.equal(editorialDraftHash('draft'),editorialDraftHash('draft'));assert.notEqual(editorialDraftHash('draft'),editorialDraftHash('draft '));assert.equal(editorialRequestKey('case','a'.repeat(64)),editorialRequestKey('case','a'.repeat(64)));});
test('truthful editorial outcomes never approve a funding packet',()=>{const subject={bodySha256:'a'.repeat(64),documentId:'doc',revisionId:'rev'};assert.equal(validateEditorialResult({outcome:'no_changes_required',findings:[],rationale:'All requested sections are coherent.',...subject},subject).packet_approval,false);assert.throws(()=>validateEditorialResult({outcome:'changes_requested',findings:[],rationale:'empty',...subject},subject));assert.throws(()=>validateEditorialResult({outcome:'no_changes_required',findings:[],rationale:'ok',...subject,packet_approval:true},subject));assert.throws(()=>validateEditorialResult({outcome:'no_changes_required',findings:[],rationale:'ok',...subject,bodySha256:'b'.repeat(64)},subject));});

test('complete read coverage permits overlap/order but rejects gaps and malformed ranges',()=>{assert(hasCompleteDraftRead([{offset:5,end:10},{offset:0,end:7}],10));assert(!hasCompleteDraftRead([{offset:0,end:4},{offset:5,end:10}],10));assert(!hasCompleteDraftRead([{offset:0,end:11}],10));});

test('readable UTF8 pages preserve multibyte boundaries and every byte',()=>{const body='aé教育×'.repeat(20);let offset=0,value='';do{const p=editorialTextPage(body,offset,7);value+=p.text;offset=p.nextOffset;}while(offset!==null);assert.equal(value,body);assert.throws(()=>editorialTextPage('é',1,4));});

function editorialAdmissionFixture() {
  const companyId = 'company', projectId = 'project', rootIssueId = 'root';
  const agentId = 'charlie', issueId = 'review', runId = 'review-run';
  const policy = {version: 1, role: 'worker', projectIds: ['portfolio', projectId], issueIds: [rootIssueId], portfolioRootIssueId: rootIssueId};
  const bodySha256 = editorialDraftHash('draft');
  const parent = {id: 'case', companyId, projectId, parentId: rootIssueId, status: 'in_review', workMode: 'standard',
    assigneeAgentId: 'beta', originKind: 'manual', originId: 'paperclip-runner:create-task:root:case:binding'};
  const root = {id: rootIssueId, companyId, projectId: 'portfolio', status: 'in_progress'};
  const context = {
    actor: {id: agentId, companyId, role: 'general', status: 'running', adapterType: 'paperclip_runner',
      adapterConfig: {provider: 'codex', engine: 'cli', disableCommandExecution: true, codexPermissionMode: 'never',
        dangerouslyBypassApprovalsAndSandbox: false, nativeFunding: policy}},
    issue: {id: issueId, companyId, projectId, parentId: parent.id, status: 'in_progress', workMode: 'standard',
      assigneeAgentId: agentId, originKind: 'manual', originId: 'paperclip-runner:create-task:case:draft-review:v1:' + bodySha256,
      originRunId: 'producer-run', createdByAgentId: 'beta', executionRunId: runId},
    run: {id: runId, companyId, agentId, nativeIssueId: issueId, runtimeMode: 'native', status: 'running'}
  };
  const config = {enabled: true, projectId, rootIssueId, rootProjectId: root.projectId,
    researcher: {agentId: 'alpha', principalId: 'a'}, producer: {agentId: 'beta', principalId: 'b'}, reviewer: {agentId, principalId: 'c'}};
  const rows = [{pluginKey: 'netrxn.inertia', companyId, status: 'ready', enabled: true, config: {nativeCaseWork: config}}];
  const binding = {companyId, projectId, issueId, agentId, runId};
  return {parent, root, config, context, bodySha256,
    admit: (completionReview = null) => selectDraftReviewAdmission(rows, binding, policy, completionReview, context, root, parent)};
}

test('an exact editorial child has the same binding when its producer enters review', () => {
  const f = editorialAdmissionFixture();
  f.parent.status = 'blocked';
  const held = f.admit();
  f.parent.status = 'in_review';
  assert.deepEqual(f.admit(), held);
  assert.equal(held.kind, 'draft-review');
  assert.equal(held.bodySha256, f.bodySha256);
  assert.equal(held.producerRunId, 'producer-run');
  assert.equal(f.admit({kind: 'active_completion_review'}), null, 'General completion-review admission remains separate');
});

test('producer in_review does not relax the exact child, actor, run, or ancestry boundary', () => {
  for (const change of [
    (f) => {f.parent.hiddenAt = new Date();},
    (f) => {f.parent.assigneeAgentId = 'alpha';},
    (f) => {f.parent.status = 'done';},
    (f) => {f.parent.status = 'cancelled';},
    (f) => {f.parent.projectId = 'another-project';},
    (f) => {f.parent.workMode = 'planning';},
    (f) => {f.root.status = 'done';},
    (f) => {f.context.issue.originId = f.context.issue.originId.replace(f.bodySha256, 'wrong');},
    (f) => {f.context.issue.createdByAgentId = 'alpha';},
    (f) => {f.context.issue.parentId = 'other';},
    (f) => {f.context.issue.status = 'in_review';},
    (f) => {f.context.issue.assigneeAgentId = 'alpha';},
    (f) => {f.context.run.status = 'succeeded';},
    (f) => {f.config.reviewer.principalId = 'b';}
  ]) {
    const f = editorialAdmissionFixture();
    change(f);
    assert.throws(() => f.admit(), /native_draft_review_scope_denied/);
  }
});
