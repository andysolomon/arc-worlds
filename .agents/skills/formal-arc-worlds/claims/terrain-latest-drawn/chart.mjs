// The claim's states and steps in the words of someone looking at a planet in orbit.
// Colors and words only: what breaks comes from TLC.
const mine = 'preview' // one orbit preview's life. The focused world's steps happen inside these names.

const state = (v) => {
  if (v.stale) return 'Shows terrain it replaced'
  if (!v.wanted[mine]) return 'Not asked for'
  if (v.drawn[mine] === v.made[mine]) return 'Drawn'
  if (v.crashedSince[mine] || v.errPending) return 'Worker stopped: keeps its old look'
  if (v.cSusp) return 'Paused'
  if (v.cActive[mine] === 0) return 'Forgotten: nothing will draw it'
  return 'On its way'
}

const step = (action, from, to) => ({
  Request: from.made[mine] === to.made[mine] ? 'the focused world is asked for'
    : to.errPending ? 'the preview is asked for, of a worker that stopped'
      : to.cSusp ? 'the preview is asked for while paused'
        : 'the preview is asked for',
  Cancel: 'a view is taken down',
  Suspend: 'the page pauses',
  Resume: 'the page wakes',
  ReceiveArtifact: from.toC[0]?.s === mine ? 'its terrain arrives' : 'the focused world\'s terrain arrives',
  ReceiveCancelled: from.toC[0]?.s === mine ? 'word arrives that its job was dropped' : 'word arrives that a focused job was dropped',
  ClientOnError: 'the page hears the worker stopped',
  WorkerRender: 'the worker takes a request',
  ClientOnError: 'the page hears the worker stopped',
  WorkerCancel: 'the worker drops cancelled work',
  WorkerSuspend: 'the worker pauses or wakes',
  JobEnds: from.wActive.s === mine ? 'the worker ends its job' : 'the worker ends the focused job',
  PumpNext: 'the worker moves on',
  Crash: 'the worker stops',
})[action] ?? action

const group = (v) => {
  const s = state(v)
  return s === 'Drawn' ? 'done' : s === 'Not asked for' ? 'idle' : s === 'Paused' ? 'paused'
    : s.startsWith('Worker stopped') ? 'failed' : s === 'On its way' ? 'waiting' : null
}

export const charts = [
  { title: 'The life of one orbit preview', state, step, group, colors: { done: 'teal', idle: 'tan', paused: 'blue', failed: 'orange', waiting: 'yellow' } },
  {
    title: 'The worker',
    state: (v) => (!v.wAlive ? (v.cHasWorker ? 'Stopped' : 'Not started')
      : v.wPump === 'busy' ? (v.wActive.s === mine ? 'Making a preview' : 'Making the focused world')
        : v.wPump === 'between' ? 'Between jobs' : v.wSusp ? 'Paused' : 'Waiting for work'),
    step: (action, from, to) => ({
      ClientOnError: 'the page hears it stopped',
      WorkerRender: to.wActive.s === from.wActive.s ? 'a request arrives' : to.wActive.s === mine ? 'a preview request arrives' : 'a focused request arrives',
      WorkerCancel: 'a cancel arrives',
      WorkerSuspend: to.wSusp ? 'a pause arrives' : 'a wake arrives',
      JobEnds: 'the job ends', Crash: 'it stops',
      PumpNext: to.wPump === 'busy' ? (to.wActive.s === mine ? 'it takes the next preview' : 'it takes the focused world') : to.wSusp ? 'it stays paused' : 'nothing is left',
      Request: from.made[mine] !== to.made[mine] ? 'the page asks for the preview' : 'the page asks for the focused world',
      Cancel: 'the page takes a view down',
      Suspend: 'the page pauses', Resume: 'the page wakes',
      ReceiveCancelled: 'the page hears a job was dropped', ReceiveArtifact: 'terrain reaches the page',
    })[action] ?? null,
  },
]
