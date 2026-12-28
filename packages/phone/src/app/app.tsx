import { tr, useLanguage } from "@secretary/tv-kit/src/i18n.ts";
import { useEffect, useRef, useState } from "preact/hooks";
import { TitleActions } from "./actions.tsx";
import { Icon, type IconName } from "./icons.tsx";
import { go, goTab, type Page, place, type Tab, TABS } from "./nav.ts";
import { Home } from "./screens/home.tsx";
import { AddToCollection, CollectionPage, CollectionsPage, FillPage, FolderActions } from "./screens/collections.tsx";
import { FolderPage, RowPage, SavedPage } from "./screens/lists.tsx";
import { AlertsPage } from "./screens/alerts.tsx";
import { Accounts, Me } from "./screens/me.tsx";
import { AddToList, AskTv, ListPage, ListsPage } from "./screens/ownlists.tsx";
import { Pair } from "./screens/pair.tsx";
import { Profiles } from "./screens/profiles.tsx";
import { Search } from "./screens/search.tsx";
import { SharePage } from "./screens/share.tsx";
import { SignIn } from "./screens/signin.tsx";
import { TitlePage } from "./screens/title.tsx";
import { MiniPlayer, TvScreen } from "./screens/tv.tsx";
import { VideoActions } from "./screens/videos.tsx";
import { TvHomePage } from "./screens/tvhome.tsx";
import { NewVersion } from "./install.tsx";
import { accounts, owner } from "./session.ts";
import { useStore } from "./store.ts";
import { Backdrop, Toast } from "./ui.tsx";

const LOOK: Record<Tab, { icon: IconName; label: () => string }> = {
  home: { icon: "home", label: () => tr("Home") },
  search: { icon: "search", label: () => tr("Search") },
  tv: { icon: "tv", label: () => "TV" },
  me: { icon: "person", label: () => tr("Me") },
};

function PageView({ page, onAdd }: { page: Page; onAdd: () => void }) {
  switch (page.at) {
    case "title": return <TitlePage type={page.type} id={page.id} />;
    case "folder": return <FolderPage collection={page.collection} folder={page.folder} />;
    case "row": return <RowPage kind={page.kind} id={page.id} />;
    case "accounts": return <Accounts />;
    case "alerts": return <AlertsPage />;
    case "saved": return <SavedPage />;
    case "lists": return <ListsPage />;
    case "list": return <ListPage id={page.id} />;
    case "tvhome": return <TvHomePage />;
    case "collections": return <CollectionsPage />;
    case "collection": return <CollectionPage id={page.id} />;
    case "fill": return <FillPage id={page.id} />;
    case "share": return <SharePage />;
    case "profiles": return <Profiles onAdd={onAdd} />;
    case "pair": return <Pair tv={page.tv} code={page.code} />;
  }
}

/** Each tab keeps its place while another shows; it is made the first time it is opened. */
function Screens({ tab, covered }: { tab: Tab; covered: boolean }) {
  const made = useRef(new Set<Tab>());
  made.current.add(tab);
  const body = (t: Tab, on: boolean) => (t === "home" ? <Home on={on} /> : t === "search" ? <Search on={on} /> : t === "tv" ? <TvScreen /> : <Me />);
  return <>{TABS.filter((t) => made.current.has(t)).map((t) => <main key={t} class={`screen is-${t}`} hidden={t !== tab} inert={covered}>{body(t, t === tab && !covered)}</main>)}</>;
}

export function App() {
  useLanguage();
  const { tab, page } = useStore(place);
  const [signing, setSigning] = useState(false);
  const [adopted, setAdopted] = useState(0);
  const any = accounts.all().length > 0;
  useEffect(() => {
    // Signed in: with one profile there is nobody else to ask for.
    if (adopted) go("#/home", true);
  }, [adopted]);
  let view;
  if (signing || !any) view = <main class="screen"><SignIn onDone={() => (setSigning(false), setAdopted((n) => n + 1))} onClose={any ? () => setSigning(false) : undefined} /></main>;
  else if (!owner) view = <main class="screen"><Profiles must onAdd={() => setSigning(true)} /></main>;
  else {
    view = (
      <>
        <Screens tab={tab} covered={page !== null} />
        {page && <main class="screen page" key={JSON.stringify(page)}><PageView page={page} onAdd={() => setSigning(true)} /></main>}
        <div class="dock">
          <NewVersion />
          {!(tab === "tv" && !page) && <MiniPlayer onOpen={() => goTab("tv")} />}
          <nav aria-label={tr("Pages")}>
            {TABS.map((t) => (
              <a key={t} href={`#/${t}`} aria-current={t === tab ? "page" : undefined} onClick={(e) => { e.preventDefault(); goTab(t); }}>
                <Icon name={LOOK[t].icon} />
                <span>{LOOK[t].label()}</span>
              </a>
            ))}
          </nav>
        </div>
        <TitleActions />
        <VideoActions />
        <FolderActions />
        <AddToCollection />
        <AddToList />
        <AskTv />
      </>
    );
  }
  return (
    <>
      <Backdrop />
      {view}
      <Toast />
    </>
  );
}
