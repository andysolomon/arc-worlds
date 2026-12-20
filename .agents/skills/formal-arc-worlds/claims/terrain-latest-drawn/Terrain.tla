------------------------------- MODULE Terrain -------------------------------
\* V2TerrainClient on the main thread, the v2 terrain worker, and the two
\* message queues between them (src/engine/v2/client.ts, src/engine/v2/worker.ts).
\* A slot is one view's request: an orbit preview, or a focused world. Each
\* request carries its slot's version, so the model can tell what was drawn.
EXTENDS Naturals, Sequences, FiniteSets
CONSTANTS Slots, Focused, MaxRequests, MaxCancels, MaxToggles, MaxCrashes
\* MaxRequests is a function: how many requests each slot may make.

VARIABLES
  \* V2TerrainClient
  wanted,       \* desired.has(slot)
  made,         \* how many requests the slot has had: the version of the latest
  order,        \* desired's keys, in Map order
  cActive,      \* active.get(slot), or 0
  completed,    \* completed.has(slot)
  cSusp,        \* suspended
  cHasWorker,   \* worker !== null
  nextId,       \* nextId
  drawn,        \* the version onArtifact last installed for the slot, or 0
  stale,        \* an artifact for a replaced request was installed
  crashedSince, \* onError told the view the worker stopped, after the slot's latest request
  \* the worker
  toW,          \* messages posted to the worker, not yet handled
  wAlive,       \* the worker is running
  wQueue,       \* queue
  wActive,      \* active
  wCancelled,   \* cancelled
  wSusp,        \* suspended
  wPump,        \* "idle", "busy" (awaiting process), "between" (awaiting the yield after a job)
  toC,          \* messages posted to the main thread, not yet handled
  errPending,   \* the worker's error event is on its way
  \* bounds on what a person and the world do
  cancels, toggles, crashes

vars == <<wanted, made, order, cActive, completed, cSusp, cHasWorker, nextId, drawn, stale,
          crashedSince, toW, wAlive, wQueue, wActive, wCancelled, wSusp, wPump, toC,
          errPending, cancels, toggles, crashes>>
workerVars == <<wAlive, wQueue, wActive, wCancelled, wSusp, wPump>>

\* The preview is asked for twice, so that it can be replaced; the focused world once.
PreviewTwice == [s \in Slots |-> IF s \in Focused THEN 1 ELSE 2]

NoJob == [id |-> 0, s |-> "none", v |-> 0]
Prio(s) == IF s \in Focused THEN 0 ELSE 1
Before(j, k) == Prio(j.s) < Prio(k.s) \/ (Prio(j.s) = Prio(k.s) /\ j.id < k.id)
Best(Q) == CHOOSE j \in Q : \A k \in Q \ {j} : Before(j, k)
Out(t, j) == [t |-> t, id |-> j.id, s |-> j.s, v |-> j.v]
Render(id, s) == [t |-> "render", id |-> id, s |-> s, v |-> made'[s]]

RECURSIVE Posts(_)
\* Cancelled notices for a set of jobs, in order of id.
Posts(Q) == IF Q = {} THEN <<>>
            ELSE LET j == CHOOSE x \in Q : \A y \in Q : x.id <= y.id
                 IN <<Out("cancelled", j)>> \o Posts(Q \ {j})

RECURSIVE Pick(_, _, _)
\* takeNext, while not suspended: the best queued job, dropping cancelled ones.
Pick(Q, C, out) ==
  IF Q = {} THEN [job |-> NoJob, q |-> Q, c |-> C, out |-> out]
  ELSE LET j == Best(Q) IN
       IF j.id \in C THEN Pick(Q \ {j}, C \ {j.id}, Append(out, Out("cancelled", j)))
       ELSE [job |-> j, q |-> Q \ {j}, c |-> C, out |-> out]

\* A post from the main thread: lost when the worker it names has stopped.
Send(q, ms) == IF cHasWorker /\ wAlive THEN q \o ms ELSE q
CancelOf(s) == IF cActive[s] # 0 THEN <<[t |-> "cancel", ids |-> {cActive[s]}]>> ELSE <<>>

Init ==
  /\ wanted = [s \in Slots |-> FALSE] /\ made = [s \in Slots |-> 0] /\ order = <<>>
  /\ cActive = [s \in Slots |-> 0] /\ completed = [s \in Slots |-> FALSE]
  /\ cSusp = FALSE /\ cHasWorker = FALSE /\ nextId = 0
  /\ drawn = [s \in Slots |-> 0] /\ stale = FALSE /\ crashedSince = [s \in Slots |-> FALSE]
  /\ toW = <<>> /\ wAlive = FALSE /\ wQueue = {} /\ wActive = NoJob /\ wCancelled = {}
  /\ wSusp = FALSE /\ wPump = "idle" /\ toC = <<>> /\ errPending = FALSE
  /\ cancels = 0 /\ toggles = 0 /\ crashes = 0

\* V2TerrainClient ----------------------------------------------------------------
Request(s) ==
  /\ made[s] < MaxRequests[s]
  /\ made' = [made EXCEPT ![s] = @ + 1]
  /\ wanted' = [wanted EXCEPT ![s] = TRUE]
  /\ order' = IF wanted[s] THEN order ELSE Append(order, s)
  /\ completed' = [completed EXCEPT ![s] = FALSE]
  /\ crashedSince' = [crashedSince EXCEPT ![s] = FALSE]
  /\ IF cSusp
     THEN /\ toW' = Send(toW, CancelOf(s)) /\ cActive' = [cActive EXCEPT ![s] = 0]
          /\ UNCHANGED <<nextId, cHasWorker, workerVars>>
     ELSE /\ nextId' = nextId + 1
          /\ cActive' = [cActive EXCEPT ![s] = nextId + 1]
          /\ IF ~cHasWorker
             THEN /\ cHasWorker' = TRUE /\ wAlive' = TRUE /\ toW' = <<Render(nextId + 1, s)>>
                  /\ wQueue' = {} /\ wActive' = NoJob /\ wCancelled' = {} /\ wSusp' = FALSE /\ wPump' = "idle"
             ELSE /\ toW' = Send(toW, CancelOf(s) \o <<Render(nextId + 1, s)>>)
                  /\ UNCHANGED <<cHasWorker, workerVars>>
  /\ UNCHANGED <<cSusp, drawn, stale, toC, errPending, cancels, toggles, crashes>>

Cancel(s) ==
  \* A run has a view taken down or the worker stopping, not both: the graph stays
  \* small enough for the bridge to take every step.
  /\ wanted[s] /\ cancels < MaxCancels /\ crashes = 0
  /\ cancels' = cancels + 1
  /\ toW' = Send(toW, CancelOf(s))
  /\ cActive' = [cActive EXCEPT ![s] = 0]
  /\ wanted' = [wanted EXCEPT ![s] = FALSE]
  /\ order' = SelectSeq(order, LAMBDA x : x # s)
  /\ completed' = [completed EXCEPT ![s] = FALSE]
  /\ UNCHANGED <<made, cSusp, cHasWorker, nextId, drawn, stale, crashedSince, workerVars,
                 toC, errPending, toggles, crashes>>

Suspend ==
  /\ ~cSusp /\ toggles < MaxToggles
  /\ toggles' = toggles + 1 /\ cSusp' = TRUE
  /\ LET ids == {cActive[s] : s \in Slots} \ {0} IN
     toW' = Send(toW, (IF ids # {} THEN <<[t |-> "cancel", ids |-> ids]>> ELSE <<>>)
                      \o <<[t |-> "suspend", on |-> TRUE]>>)
  /\ cActive' = [s \in Slots |-> 0]
  /\ UNCHANGED <<wanted, made, order, completed, cHasWorker, nextId, drawn, stale, crashedSince,
                 workerVars, toC, errPending, cancels, crashes>>

\* Only jobs interrupted before completion are requested again.
Resume ==
  /\ cSusp /\ toggles < MaxToggles
  /\ toggles' = toggles + 1 /\ cSusp' = FALSE
  /\ LET ds == SelectSeq(order, LAMBDA s : wanted[s] /\ ~completed[s] /\ cActive[s] = 0)
         renders == [i \in 1..Len(ds) |-> [t |-> "render", id |-> nextId + i, s |-> ds[i], v |-> made[ds[i]]]]
         IdOf(s) == nextId + (CHOOSE i \in 1..Len(ds) : ds[i] = s)
     IN /\ nextId' = nextId + Len(ds)
        /\ cActive' = [s \in Slots |-> IF \E i \in 1..Len(ds) : ds[i] = s THEN IdOf(s) ELSE cActive[s]]
        /\ IF ~cHasWorker
           THEN IF ds = <<>>
                THEN UNCHANGED <<toW, cHasWorker, workerVars>>
                ELSE /\ cHasWorker' = TRUE /\ wAlive' = TRUE /\ toW' = renders
                     /\ wQueue' = {} /\ wActive' = NoJob /\ wCancelled' = {} /\ wSusp' = FALSE /\ wPump' = "idle"
           ELSE /\ toW' = Send(toW, <<[t |-> "suspend", on |-> FALSE]>> \o renders)
                /\ UNCHANGED <<cHasWorker, workerVars>>
  /\ UNCHANGED <<wanted, made, order, completed, drawn, stale, crashedSince, toC, errPending,
                 cancels, crashes>>

\* receive: an artifact is installed only for the slot's active request.
ReceiveArtifact ==
  /\ toC # <<>> /\ Head(toC).t = "artifact"
  /\ LET m == Head(toC) IN
     /\ toC' = Tail(toC)
     /\ IF ~cSusp /\ cActive[m.s] = m.id
        THEN /\ cActive' = [cActive EXCEPT ![m.s] = 0]
             /\ completed' = [completed EXCEPT ![m.s] = TRUE]
             /\ drawn' = [drawn EXCEPT ![m.s] = m.v]
             /\ stale' = (stale \/ ~wanted[m.s] \/ m.v # made[m.s])
        ELSE UNCHANGED <<cActive, completed, drawn, stale>>
  /\ UNCHANGED <<wanted, made, order, cSusp, cHasWorker, nextId, crashedSince, toW, workerVars,
                 errPending, cancels, toggles, crashes>>

\* A cancellation of the slot's active request is the worker's own (the client
\* clears active before every cancel it sends): the client asks again.
ReceiveCancelled ==
  /\ toC # <<>> /\ Head(toC).t = "cancelled"
  /\ LET m == Head(toC) IN
     /\ toC' = Tail(toC)
     /\ IF cActive[m.s] = m.id /\ ~cSusp
        THEN /\ nextId' = nextId + 1
             /\ cActive' = [cActive EXCEPT ![m.s] = nextId + 1]
             /\ toW' = Send(toW, <<[t |-> "render", id |-> nextId + 1, s |-> m.s, v |-> made[m.s]]>>)
        ELSE /\ cActive' = IF cActive[m.s] = m.id THEN [cActive EXCEPT ![m.s] = 0] ELSE cActive
             /\ UNCHANGED <<nextId, toW>>
  /\ UNCHANGED <<wanted, made, order, completed, cSusp, cHasWorker, drawn, stale,
                 crashedSince, workerVars, errPending, cancels, toggles, crashes>>

\* worker.onerror
ClientOnError ==
  /\ errPending
  /\ errPending' = FALSE /\ cHasWorker' = FALSE
  /\ cActive' = [s \in Slots |-> 0]
  /\ crashedSince' = [s \in Slots |-> TRUE]
  /\ UNCHANGED <<wanted, made, order, completed, cSusp, nextId, drawn, stale, toW, workerVars,
                 toC, cancels, toggles, crashes>>

\* The worker --------------------------------------------------------------------
WorkerGets(m) == wAlive /\ toW # <<>> /\ Head(toW).t = m

\* enqueue
WorkerRender ==
  /\ WorkerGets("render")
  /\ LET m == Head(toW)
         job == [id |-> m.id, s |-> m.s, v |-> m.v]
         \* A focused request cancels a lower-priority job that is running.
         c == IF wActive # NoJob /\ Prio(job.s) < Prio(wActive.s) THEN wCancelled \cup {wActive.id} ELSE wCancelled
         p == Pick(wQueue \cup {job}, c, <<>>)
     IN /\ toW' = Tail(toW)
        /\ IF wSusp
           THEN /\ toC' = Append(toC, Out("cancelled", job)) /\ wCancelled' = c
                /\ UNCHANGED <<wQueue, wActive, wPump>>
           ELSE IF wPump = "idle"
                THEN /\ wActive' = p.job /\ wQueue' = p.q /\ wCancelled' = p.c /\ toC' = toC \o p.out
                     /\ wPump' = IF p.job = NoJob THEN "idle" ELSE "busy"
                ELSE /\ wQueue' = wQueue \cup {job} /\ wCancelled' = c
                     /\ UNCHANGED <<wActive, wPump, toC>>
  /\ UNCHANGED <<wanted, made, order, cActive, completed, cSusp, cHasWorker, nextId, drawn, stale,
                 crashedSince, wAlive, wSusp, errPending, cancels, toggles, crashes>>

\* cancel: queued jobs go at once; a running one notices at its next yield.
WorkerCancel ==
  /\ WorkerGets("cancel")
  /\ LET ids == Head(toW).ids
         gone == {j \in wQueue : j.id \in ids}
     IN /\ toW' = Tail(toW)
        /\ wQueue' = wQueue \ gone
        \* The code keeps every id it is sent; one that is neither queued nor
        \* running is never looked at again, so the model keeps only the running one.
        /\ wCancelled' = (wCancelled \cup (ids \cap {wActive.id})) \ {0}
        /\ toC' = toC \o Posts(gone)
  /\ UNCHANGED <<wanted, made, order, cActive, completed, cSusp, cHasWorker, nextId, drawn, stale,
                 crashedSince, wAlive, wActive, wSusp, wPump, errPending, cancels, toggles, crashes>>

\* setSuspended
WorkerSuspend ==
  /\ WorkerGets("suspend")
  /\ LET on == Head(toW).on IN
     /\ toW' = Tail(toW)
     /\ wSusp' = on
     /\ IF on
        THEN /\ wCancelled' = IF wActive # NoJob THEN wCancelled \cup {wActive.id} ELSE wCancelled
             /\ wQueue' = {} /\ toC' = toC \o Posts(wQueue)
             /\ UNCHANGED <<wActive, wPump>>
        ELSE IF wPump = "idle"
             THEN LET p == Pick(wQueue, wCancelled, <<>>) IN
                  /\ wActive' = p.job /\ wQueue' = p.q /\ wCancelled' = p.c /\ toC' = toC \o p.out
                  /\ wPump' = IF p.job = NoJob THEN "idle" ELSE "busy"
             ELSE UNCHANGED <<wQueue, wActive, wCancelled, wPump, toC>>
  /\ UNCHANGED <<wanted, made, order, cActive, completed, cSusp, cHasWorker, nextId, drawn, stale,
                 crashedSince, wAlive, errPending, cancels, toggles, crashes>>

\* process: the job ends at a yield where it is cancelled, or at the end with
\* its artifact. It is cancelled while the worker is suspended or its id is
\* marked; either may change while it runs.
JobEnds ==
  /\ wAlive /\ wPump = "busy"
  /\ LET c == wSusp \/ wActive.id \in wCancelled IN
     toC' = Append(toC, Out(IF c THEN "cancelled" ELSE "artifact", wActive))
  /\ wCancelled' = wCancelled \ {wActive.id}
  /\ wActive' = NoJob /\ wPump' = "between"
  /\ UNCHANGED <<wanted, made, order, cActive, completed, cSusp, cHasWorker, nextId, drawn, stale,
                 crashedSince, toW, wAlive, wQueue, wSusp, errPending, cancels, toggles, crashes>>

\* pump, after the yield that follows a job.
PumpNext ==
  /\ wAlive /\ wPump = "between"
  /\ IF wSusp
     THEN /\ wPump' = "idle" /\ UNCHANGED <<wQueue, wActive, wCancelled, toC>>
     ELSE LET p == Pick(wQueue, wCancelled, <<>>) IN
          /\ wActive' = p.job /\ wQueue' = p.q /\ wCancelled' = p.c /\ toC' = toC \o p.out
          /\ wPump' = IF p.job = NoJob THEN "idle" ELSE "busy"
  /\ UNCHANGED <<wanted, made, order, cActive, completed, cSusp, cHasWorker, nextId, drawn, stale,
                 crashedSince, toW, wAlive, wSusp, errPending, cancels, toggles, crashes>>

\* The world ---------------------------------------------------------------------
\* The worker stops: what was posted to it is lost, what it posted still arrives.
Crash ==
  /\ wAlive /\ crashes < MaxCrashes /\ cancels = 0
  /\ crashes' = crashes + 1 /\ errPending' = TRUE
  /\ wAlive' = FALSE /\ toW' = <<>>
  /\ wQueue' = {} /\ wActive' = NoJob /\ wCancelled' = {} /\ wSusp' = FALSE /\ wPump' = "idle"
  /\ UNCHANGED <<wanted, made, order, cActive, completed, cSusp, cHasWorker, nextId, drawn, stale,
                 crashedSince, toC, cancels, toggles>>

Next ==
  \/ \E s \in Slots : Request(s)
  \/ \E s \in Slots : Cancel(s)
  \/ Suspend
  \/ Resume
  \/ ReceiveArtifact
  \/ ReceiveCancelled
  \/ ClientOnError
  \/ WorkerRender
  \/ WorkerCancel
  \/ WorkerSuspend
  \/ JobEnds
  \/ PumpNext
  \/ Crash

\* Messages are delivered, the worker runs each job to an end, and the error event comes.
Fairness ==
  /\ WF_vars(ReceiveArtifact) /\ WF_vars(ReceiveCancelled) /\ WF_vars(ClientOnError)
  /\ WF_vars(WorkerRender) /\ WF_vars(WorkerCancel) /\ WF_vars(WorkerSuspend)
  /\ WF_vars(JobEnds) /\ WF_vars(PumpNext)

Spec == Init /\ [][Next]_vars /\ Fairness

\* Promises ------------------------------------------------------------------------
\* A view never shows terrain from a request it has already replaced or dropped.
NeverStale == ~stale
\* While the page is awake, every view ends up showing the terrain of its latest request, unless the worker stopped after that request.
LatestDrawn ==
  <>[](~cSusp => \A s \in Slots : ~wanted[s] \/ drawn[s] = made[s] \/ crashedSince[s])
=============================================================================
