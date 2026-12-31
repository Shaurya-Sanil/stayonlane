// The web UI: loads the team's data, then shows the page the address bar
// points at (docs/SPEC.md section 12.2).

import { useCallback } from 'react';
import type { Snapshot } from '../core/snapshot-types.js';
import { ActionsProvider } from './components/Actions.js';
import { Fix } from './components/bits.js';
import { Header, pagesFor } from './components/Header.js';
import { PlanReview } from './components/PlanReview.js';
import { NewAnswers, Questions } from './components/Questions.js';
import { JoinPanel } from './components/Setup.js';
import { TaskPanel } from './components/TaskPanel.js';
import { capitalize } from './lib/board-view.js';
import { useRoute, useSnapshot } from './lib/hooks.js';
import { Board } from './views/Board.js';
import { HandInPage } from './views/HandIn.js';
import { Ideas } from './views/Ideas.js';
import { Lanes } from './views/Lanes.js';
import { MyWork } from './views/MyWork.js';
import { Prototypes } from './views/Prototypes.js';
import { Report } from './views/Report.js';
import { Team } from './views/Team.js';

export function App() {
  const { loading, reload, replace } = useSnapshot();

  if (loading.status === 'loading') {
    return <p className="loading">Loading your team...</p>;
  }
  if (loading.status === 'failed') {
    return (
      <main className="problem" role="alert">
        <h1>Something went wrong</h1>
        <p>{capitalize(loading.error)}</p>
        <Fix fix={loading.fix} />
      </main>
    );
  }
  return (
    // Buttons anywhere on the page run their actions through this.
    <ActionsProvider onSnapshot={replace} onReload={reload}>
      <Shell snapshot={loading.snapshot} />
    </ActionsProvider>
  );
}

function Shell({ snapshot }: { snapshot: Snapshot }) {
  const [route, navigate] = useRoute();
  // A page this snapshot doesn't have (My work on the public site) shows the lanes.
  // The hand-in report has no tab of its own, but every snapshot has it.
  const known =
    route.page === 'hand-in' || pagesFor(snapshot).some((tab) => tab.page === route.page);
  const page = known ? route.page : 'lanes';
  // Task details open over whichever page you're on.
  const openTask = useCallback((taskId: string) => navigate({ page, taskId }), [navigate, page]);
  const closeTask = useCallback(() => navigate({ page, taskId: null }), [navigate, page]);
  const openedTask = snapshot.tasks.find((task) => task.id === route.taskId);

  return (
    // app-document: the hand-in report prints as a plain document (styles.css).
    <div className={page === 'hand-in' ? 'app app-document' : 'app'}>
      {/* The hand-in report is part of Report, so that tab stays lit. */}
      <Header snapshot={snapshot} page={page === 'hand-in' ? 'report' : page} />
      <main className="page">
        <Notices snapshot={snapshot} />
        {page === 'lanes' && <Lanes snapshot={snapshot} onOpen={openTask} />}
        {page === 'board' && <Board snapshot={snapshot} onOpen={openTask} />}
        {page === 'work' && <MyWork snapshot={snapshot} onOpen={openTask} />}
        {page === 'ideas' && <Ideas snapshot={snapshot} />}
        {page === 'prototypes' && <Prototypes snapshot={snapshot} />}
        {page === 'team' && <Team snapshot={snapshot} onOpen={openTask} />}
        {page === 'report' && <Report snapshot={snapshot} onOpen={openTask} />}
        {/* An old link to a report nobody has created shows the Report page instead. */}
        {page === 'hand-in' &&
          (snapshot.written === null ? (
            <Report snapshot={snapshot} onOpen={openTask} />
          ) : (
            <HandInPage snapshot={snapshot} />
          ))}
      </main>
      {openedTask && (
        <TaskPanel snapshot={snapshot} task={openedTask} onOpen={openTask} onClose={closeTask} />
      )}
    </div>
  );
}

/** Things worth knowing before reading the board. */
function Notices({ snapshot }: { snapshot: Snapshot }) {
  return (
    <>
      {/* Not joined yet: that comes first, here on any page, with a button. */}
      {snapshot.mode === 'local' && snapshot.me === null && <JoinPanel snapshot={snapshot} />}
      {/* The whole group waits for this answer, so it's on every page too. */}
      {snapshot.plan !== null && <PlanReview snapshot={snapshot} plan={snapshot.plan} />}
      {/* Someone waits for these answers, or got one: on every page as well. */}
      <Questions snapshot={snapshot} />
      <NewAnswers snapshot={snapshot} />
      {snapshot.warnings.map((warning) => (
        <div key={warning} className="notice notice-warning">
          {warning}
        </div>
      ))}
    </>
  );
}
