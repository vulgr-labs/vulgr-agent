/*
 * What's new — the release notes shown in the app.
 *
 * To announce a release, add an entry at the top of RELEASE_NOTES with the version from
 * package.json. The first time someone opens that version the notes open by themselves;
 * after that they open from Settings, search and the reminder over the profile.
 *
 *   highlights  the few things worth a paragraph, each 'new' or 'improved'; `action` adds a
 *               button that takes you there
 *   fixes       one line each
 *
 * Write both languages; other languages fall back to English. A version with no entry here
 * shows its GitHub release notes instead (.github/release-notes.md), so every update has notes.
 */

export type Text = { en: string; tr: string };

/** Where a highlight's button takes you. */
export type WhatsNewAction = 'profile' | 'themes' | 'backdrop' | 'files' | 'chat' | 'terminal';

export type HighlightIcon =
  | 'profile'
  | 'palette'
  | 'image'
  | 'file'
  | 'diff'
  | 'terminal'
  | 'copy'
  | 'sidebar'
  | 'sparkle';

export interface ReleaseNote {
  version: string;
  /** YYYY-MM-DD */
  date: string;
  title: Text;
  /** One line under the title. */
  summary?: Text;
  highlights: Array<{
    kind: 'new' | 'improved';
    icon: HighlightIcon;
    title: Text;
    body: Text;
    action?: { label: Text; to: WhatsNewAction };
  }>;
  fixes?: Text[];
}

export const RELEASE_NOTES: ReleaseNote[] = [
  {
    version: '0.7.0-beta',
    date: '2026-12-31',
    title: { en: 'Bots, your repository and phones beside the chat', tr: 'Botlar, depon ve sohbetin yanında telefonlar' },
    summary: {
      en: 'Chat and terminals share one screen, and more of the work around the code happens in Vulgr.',
      tr: 'Sohbet ve terminaller aynı ekranda. Kodun çevresindeki işlerin daha fazlası artık Vulgr içinde.',
    },
    highlights: [
      {
        kind: 'improved',
        icon: 'terminal',
        title: { en: 'Chat and terminals on one screen', tr: 'Sohbet ve terminaller tek ekranda' },
        body: {
          en: 'Open either beside the other instead of switching modes. Drag a terminal to any side of another to split, and give a chat a worktree of its own.',
          tr: 'Mod değiştirmek yerine birini ötekinin yanında aç. Bölmek için bir terminali diğerinin istediğin kenarına sürükle, istersen sohbete kendi worktree’sini ver.',
        },
        action: { label: { en: 'Open the terminal', tr: 'Terminali aç' }, to: 'terminal' },
      },
      {
        kind: 'new',
        icon: 'sparkle',
        title: { en: 'Bots', tr: 'Botlar' },
        body: {
          en: 'Teammates that split what you ask into tasks for agents, each in its own worktree. They keep notes, start routines on a schedule while the app is open, and take review comments on their pull requests back to the agent.',
          tr: 'İstediğin işi görevlere bölüp her birini ayrı worktree’de ajanlara veren ekip arkadaşları. Not tutar, uygulama açıkken zamanlanmış rutinleri başlatır, pull request’lerine gelen inceleme yorumlarını ajana götürür.',
        },
        action: { label: { en: 'Open AI chat', tr: 'AI chat’i aç' }, to: 'chat' },
      },
      {
        kind: 'new',
        icon: 'diff',
        title: { en: 'Repository page', tr: 'Depo sayfası' },
        body: {
          en: 'Read, merge or send back pull requests on a timeline. CI runs, GitHub issues, Linear issues and your worktrees are there too, and an issue, a failing run or review comments can go to an agent.',
          tr: 'Pull request’leri zaman çizelgesinde incele, birleştir ya da notla geri gönder. CI koşuları, GitHub ve Linear issue’ları ile worktree’lerin de orada. Bir issue’yu, düşen bir CI koşusunu ya da inceleme yorumlarını ajana verebilirsin.',
        },
      },
      {
        kind: 'new',
        icon: 'image',
        title: { en: 'iOS and Android beside the chat', tr: 'Sohbetin yanında iOS ve Android' },
        body: {
          en: 'Run a simulator, an emulator or an Android phone on a cable next to the conversation, use it with the mouse and keyboard, and add its screen to your message. iOS needs a Mac with Xcode, and AXe for taps; Android needs the Android SDK.',
          tr: 'Simülatörü, emülatörü ya da kabloyla bağlı bir Android telefonu sohbetin yanında çalıştır, fare ve klavyeyle kullan, ekranını mesajına ekle. iOS için Xcode kurulu bir Mac, dokunma için AXe; Android için Android SDK gerekir.',
        },
      },
      {
        kind: 'new',
        icon: 'file',
        title: { en: 'Practice while you wait', tr: 'Beklerken pratik yap' },
        body: {
          en: 'Solve a short problem while an agent works, or answer questions about your project’s architecture. What you miss comes back sooner. Search for Practice to open it.',
          tr: 'Ajan çalışırken kısa bir problem çöz ya da projenin mimarisiyle ilgili soruları yanıtla. Yanlış yaptıkların daha erken geri gelir. Açmak için aramaya Pratik yaz.',
        },
      },
      {
        kind: 'new',
        icon: 'profile',
        title: { en: 'Your phone as a companion', tr: 'Telefonun yanında' },
        body: {
          en: 'Approve what agents ask for, follow runs and send tasks from your phone. Included in Pro.',
          tr: 'Ajanların onay isteklerini telefonundan yanıtla, çalışmaları takip et ve görev gönder. Pro’ya dahil.',
        },
      },
      {
        kind: 'improved',
        icon: 'palette',
        title: { en: 'A calmer chat', tr: 'Daha sakin bir sohbet' },
        body: {
          en: 'What an agent thinks and does folds into one line, and answers are easier to read. Snow falls and octopuses swim behind the chat; turn either off in Settings > Themes.',
          tr: 'Ajanın düşündükleri ve yaptıkları tek satırda toplanıyor, yanıtlar daha rahat okunuyor. Sohbetin arkasında kar yağıyor, ahtapotlar yüzüyor; ikisini de Ayarlar > Temalar’dan kapatabilirsin.',
        },
        action: { label: { en: 'Open themes', tr: 'Temaları aç' }, to: 'themes' },
      },
    ],
    fixes: [
      { en: 'Team mode is full size for everyone: up to 12 roles and 3 agents at once.', tr: 'Team modu herkes için tam boyutta: 12 role kadar ve aynı anda 3 ajan.' },
      { en: 'Shared sessions on Free last 10 minutes with 2 people. Pro has no time limit and seats 5.', tr: 'Free planda ortak oturumlar 2 kişiyle 10 dakika sürüyor. Pro’da süre sınırı yok ve 5 kişi katılabiliyor.' },
      { en: 'Models and their effort levels are listed live from the installed Claude Code and Codex.', tr: 'Modeller ve effort seviyeleri kurulu Claude Code ve Codex’ten canlı alınıyor.' },
      { en: 'What is left of each agent’s plan is shown at the foot of the sidebar.', tr: 'Her ajanın planından kalan miktar kenar çubuğunun altında gösteriliyor.' },
      { en: 'Long chats respond faster while you type.', tr: 'Uzun sohbetlerde yazarken arayüz daha hızlı yanıt veriyor.' },
      { en: 'Worktrees can be created when no branch is checked out.', tr: 'Hiçbir dal seçili değilken de worktree oluşturulabiliyor.' },
      { en: 'The Packages screen is gone.', tr: 'Paketler ekranı kaldırıldı.' },
    ],
  },
  {
    version: '0.6.1-beta',
    date: '2026-11-17',
    title: { en: 'Antigravity CLI hotfix', tr: 'Antigravity CLI düzeltmesi' },
    highlights: [],
    fixes: [
      {
        en: 'CLI detection skips the Antigravity desktop launcher, preventing an EPIPE popup when Vulgr opens.',
        tr: 'CLI kontrolü Antigravity masaüstü uygulamasını atlıyor ve Vulgr açılırken çıkan EPIPE hatasını önlüyor.',
      },
      {
        en: 'If AGY is selected and its executable is missing, chat reports the missing AGY CLI directly.',
        tr: 'AGY seçiliyse ve çalıştırılabilir dosyası bulunamazsa sohbet doğrudan eksik AGY CLI’ı bildiriyor.',
      },
    ],
  },
  {
    version: '0.6.0-beta',
    date: '2026-11-17',
    title: { en: 'Work together in Team Session', tr: 'Team Session ile birlikte çalış' },
    summary: {
      en: 'Bring your teammates and their AI agents into one shared chat.',
      tr: 'Ekip arkadaşların ve onların yapay zekâ ajanları aynı sohbette.',
    },
    highlights: [
      {
        kind: 'new',
        icon: 'sparkle',
        title: { en: 'Your team, your agents', tr: 'Ekibin ve ajanların' },
        body: {
          en: 'Connect Claude Code, Codex, or Antigravity in a Git branch session. Choose your own model and effort. Use @ to reach agents by owner, or send a message to the team.',
          tr: 'Git dalı oturumuna Claude Code, Codex veya Antigravity bağla. Kendi modelini ve effort seviyeni seç. @ menüsünden sahibine göre ajanları etiketle ya da ekibe mesaj yaz.',
        },
        action: { label: { en: 'Open AI chat', tr: 'AI chat’i aç' }, to: 'chat' },
      },
      {
        kind: 'new',
        icon: 'sidebar',
        title: { en: 'Live cursors and highlights', tr: 'Canlı imleçler ve vurgular' },
        body: {
          en: 'See teammates’ cursors in the shared Git branch chat. Select text and choose Highlight to bring everyone to the message for ten seconds.',
          tr: 'Ortak Git dalı sohbetinde ekip arkadaşlarının imleçlerini gör. Metni seçip Vurgula’ya basınca herkesin sohbeti o mesaja kayar ve vurgu on saniye görünür.',
        },
      },
      {
        kind: 'improved',
        icon: 'file',
        title: { en: 'Pick up where you left off', tr: 'Kaldığın yerden devam et' },
        body: {
          en: 'Reopen past sessions, expand agent activity, and resize My Conversation to follow your own messages and replies.',
          tr: 'Eski oturumları tekrar aç, ajan etkinliğini genişlet ve kendi mesajlarınla yanıtlarını takip etmek için Sohbetim panelini yeniden boyutlandır.',
        },
      },
      {
        kind: 'new',
        icon: 'image',
        title: { en: 'Images and links in chat', tr: 'Sohbette görseller ve bağlantılar' },
        body: {
          en: 'Paste or drop images into Solo, Team, and Team Session chats. View image replies and click links in messages.',
          tr: 'Solo, Team ve Team Session sohbetlerine görsel yapıştır veya sürükleyip bırak. Ajanların görsel yanıtlarını gör ve mesajlardaki bağlantılara tıkla.',
        },
      },
    ],
    fixes: [
      { en: 'Team seats reflect joined participants, and unanswered invites expire.', tr: 'Koltuk sayısı oturuma katılan kişileri gösteriyor ve yanıtsız davetlerin süresi doluyor.' },
      { en: 'Plain messages and agent requests stay in order, and multi-agent mentions reach their selected targets.', tr: 'Sohbet mesajları ve ajan istekleri zaman sırasını koruyor. Çoklu etiketler seçilen ajanlara ulaşıyor.' },
      { en: 'Reopening a Git session reuses its existing worktree when possible.', tr: 'Git oturumu tekrar açılırken mümkün olduğunda mevcut worktree kullanılıyor.' },
      { en: 'Team plan checks retry temporary failures, and Windows starts CLIs more reliably.', tr: 'Team planı kontrolü geçici hatalarda yeniden deneniyor. Windows’ta CLI başlatma daha güvenilir.' },
    ],
  },
  {
    version: '0.5.0-beta',
    date: '2026-11-05',
    title: { en: 'A new look for Vulgr', tr: 'Vulgr için yeni bir görünüm' },
    summary: {
      en: 'Redesigned from the sidebar up: darker, quieter and easier to read.',
      tr: 'Kenar çubuğundan başlayarak yeniden tasarlandı: daha koyu, daha sakin ve daha okunaklı.',
    },
    highlights: [
      {
        kind: 'improved',
        icon: 'sidebar',
        title: { en: 'New shell', tr: 'Yeni arayüz' },
        body: {
          en: 'A near-black sidebar with a single floating panel, your logo and profile in place, and a red accent.',
          tr: 'Tek bir yüzen panelli koyu kenar çubuğu, logon ve profilin yerinde, kırmızı bir vurgu rengi.',
        },
      },
      {
        kind: 'improved',
        icon: 'terminal',
        title: { en: 'Simpler terminal', tr: 'Daha sade terminal' },
        body: {
          en: 'Orchestra and the other tools moved out of the CLI view, so it’s only your terminal now. To split it, press Ctrl+Shift+D or Ctrl+Shift+E.',
          tr: 'Orkestra ve diğer araçlar CLI görünümünden çıktı, artık yalnızca terminalin var. Bölmek için Ctrl+Shift+D ya da Ctrl+Shift+E.',
        },
        action: { label: { en: 'Open the terminal', tr: 'Terminali aç' }, to: 'terminal' },
      },
      {
        kind: 'new',
        icon: 'sparkle',
        title: { en: 'Agents page', tr: 'Ajanlar sayfası' },
        body: {
          en: 'Pick a flow, write the goal and press Enter. Project memory and past runs are one click away.',
          tr: 'Bir akış seç, hedefi yaz ve Enter’a bas. Proje hafızası ve geçmiş çalıştırmalar bir tık uzakta.',
        },
      },
      {
        kind: 'improved',
        icon: 'sparkle',
        title: { en: 'AI chat', tr: 'AI chat' },
        body: {
          en: 'A cleaner chat list, a model picker that always fits on screen, and a new fire effect at Max effort.',
          tr: 'Daha temiz bir sohbet listesi, ekrana her zaman sığan model seçici ve Max effort için yeni bir ateş efekti.',
        },
        action: { label: { en: 'Open AI chat', tr: 'AI chat’i aç' }, to: 'chat' },
      },
      {
        kind: 'improved',
        icon: 'diff',
        title: { en: 'Review changes', tr: 'Değişiklikleri incele' },
        body: {
          en: 'Rebuilt as two calm columns, with commit at the bottom of the list.',
          tr: 'İki sakin sütun olarak yeniden yapıldı, commit listenin altında.',
        },
      },
      {
        kind: 'improved',
        icon: 'profile',
        title: { en: 'Settings and profile', tr: 'Ayarlar ve profil' },
        body: {
          en: 'Settings fills the window, and your profile now lives there.',
          tr: 'Ayarlar tüm pencereyi kaplıyor, profilin de artık orada.',
        },
        action: { label: { en: 'Open your profile', tr: 'Profilini aç' }, to: 'profile' },
      },
    ],
    fixes: [
      { en: 'You can select and copy text in AI chat messages.', tr: 'AI chat mesajlarındaki metni seçip kopyalayabilirsin.' },
      { en: 'Closing What’s new no longer blanks the window.', tr: 'Yenilikler kapatılınca pencere artık boş kalmıyor.' },
      { en: 'Split panes open reliably from the terminal.', tr: 'Bölünmüş paneller terminalden sorunsuz açılıyor.' },
      { en: 'The activity graph fits its space.', tr: 'Aktivite grafiği alanına sığıyor.' },
      {
        en: 'Agents install through npm when its global folder is owned by root.',
        tr: 'npm’in global klasörü root’a ait olsa da ajanlar npm ile kuruluyor.',
      },
    ],
  },
  {
    version: '0.4.1-beta',
    date: '2026-11-02',
    title: { en: 'Codex works again on Windows', tr: 'Codex Windows’ta yeniden çalışıyor' },
    summary: {
      en: 'Fixes for agents installed with npm on Windows and for the latest Codex.',
      tr: 'Windows’ta npm ile kurulan ajanlar ve Codex’in son sürümü için düzeltmeler.',
    },
    highlights: [],
    fixes: [
      {
        en: 'Windows: agents installed with npm (Codex, Claude, Gemini…) no longer fail with “spawn … ENOENT”.',
        tr: 'Windows: npm ile kurulan ajanlar (Codex, Claude, Gemini…) artık “spawn … ENOENT” hatası vermiyor.',
      },
      {
        en: 'Codex in the AI chat works with Codex 0.166 and later, which dropped --full-auto.',
        tr: 'AI chat’teki Codex, --full-auto’yu kaldıran Codex 0.166 ve sonrasıyla çalışıyor.',
      },
      {
        en: 'The AI chat uses the Codex command set in Settings, like the terminal does.',
        tr: 'AI chat, terminal gibi Ayarlar’daki Codex komutunu kullanıyor.',
      },
    ],
  },
  {
    version: '0.4.0-beta',
    date: '2026-11-01',
    title: { en: 'Profiles, themes and a calmer terminal', tr: 'Profiller, temalar ve daha sakin bir terminal' },
    summary: {
      en: 'A profile with your Vulgr activity, a theme system you can extend, and a quieter terminal.',
      tr: 'Vulgr aktiviteni gösteren bir profil, genişletilebilir bir tema sistemi ve daha sade bir terminal.',
    },
    highlights: [
      {
        kind: 'new',
        icon: 'profile',
        title: { en: 'Your profile and activity', tr: 'Profilin ve aktiviten' },
        body: {
          en: 'Click your card in the sidebar: a year of Vulgr activity like GitHub’s graph, streaks, and a banner, avatar, status and accent color you choose. Only daily counts are kept, on your computer.',
          tr: 'Kenar çubuğundaki kartına tıkla: GitHub’daki gibi bir yıllık Vulgr aktiviten, serilerin; seçtiğin kapak, avatar, durum ve vurgu rengi. Sadece günlük sayılar tutulur, o da bilgisayarında.',
        },
        action: { label: { en: 'Open profile', tr: 'Profili aç' }, to: 'profile' },
      },
      {
        kind: 'new',
        icon: 'palette',
        title: { en: 'Vulgr Dark and well-known themes', tr: 'Vulgr Dark ve bilinen temalar' },
        body: {
          en: 'A warm new default, plus Dracula, Nord, Tokyo Night, Catppuccin, Gruvbox and more. Make your own in the theme editor and share it as a file.',
          tr: 'Sıcak tonlu yeni varsayılan tema; yanında Dracula, Nord, Tokyo Night, Catppuccin, Gruvbox ve dahası. Tema düzenleyicide kendi temanı yap, dosya olarak paylaş.',
        },
        action: { label: { en: 'Pick a theme', tr: 'Tema seç' }, to: 'themes' },
      },
      {
        kind: 'new',
        icon: 'image',
        title: { en: 'Backdrops for the chat and sidebars', tr: 'Sohbet ve kenar çubuğu için arka plan' },
        body: {
          en: 'Put a picture behind the AI chat, and a different one behind the sidebars if you like. Dim and blur keep the text readable.',
          tr: 'AI sohbetin arkasına bir görsel koy, istersen kenar çubuklarına başka bir tane. Karartma ve bulanıklık yazıları okunur tutar.',
        },
        action: { label: { en: 'Choose a backdrop', tr: 'Arka plan seç' }, to: 'backdrop' },
      },
      {
        kind: 'new',
        icon: 'file',
        title: { en: 'Edit files in the app', tr: 'Dosyaları uygulamada düzenle' },
        body: {
          en: 'Browse the project, open files in tabs, edit with completion and save. Markdown has a preview.',
          tr: 'Projede gezin, dosyaları sekmelerde aç, otomatik tamamlamayla düzenle ve kaydet. Markdown için önizleme var.',
        },
        action: { label: { en: 'Open files', tr: 'Dosyaları aç' }, to: 'files' },
      },
      {
        kind: 'new',
        icon: 'diff',
        title: { en: 'See what Claude changed', tr: 'Claude’un neyi değiştirdiğini gör' },
        body: {
          en: 'When Claude edits files in the chat, each file shows up as a diff card: removed lines in red, added in green.',
          tr: 'Claude sohbette dosya düzenlediğinde her dosya bir fark kartı olarak görünür: silinen satırlar kırmızı, eklenenler yeşil.',
        },
        action: { label: { en: 'Open the chat', tr: 'Sohbeti aç' }, to: 'chat' },
      },
      {
        kind: 'improved',
        icon: 'terminal',
        title: { en: 'A calmer terminal', tr: 'Daha sakin bir terminal' },
        body: {
          en: 'A cleaner command box (# describes a command, ? asks Claude), a new empty screen to start agents from, and a simpler sidebar with each agent’s logo.',
          tr: 'Daha sade bir komut kutusu (# ile komutu tarif et, ? ile Claude’a sor), ajan başlatabileceğin yeni boş ekran ve her ajanın logosuyla daha sade bir kenar çubuğu.',
        },
        action: { label: { en: 'Open the terminal', tr: 'Terminali aç' }, to: 'terminal' },
      },
      {
        kind: 'improved',
        icon: 'copy',
        title: { en: 'Copying from the terminal', tr: 'Terminalden kopyalama' },
        body: {
          en: 'Select text and press ⌘C, or right-click for copy, paste, last command, last output and more.',
          tr: 'Metni seçip ⌘C’ye bas ya da sağ tıkla: kopyala, yapıştır, son komut, son çıktı ve dahası.',
        },
      },
    ],
    fixes: [
      { en: 'Settings: Back works again and no longer sits under the view switch.', tr: 'Ayarlar: Geri düğmesi yeniden çalışıyor ve görünüm düğmesinin altında kalmıyor.' },
      { en: 'The idle terminal no longer shows a stray cursor or takes typing meant for the command box.', tr: 'Boştaki terminal artık başıboş bir imleç göstermiyor ve komut kutusuna yazılanı almıyor.' },
      { en: 'Escape in the profile no longer reaches the screens behind it.', tr: 'Profildeyken Esc artık arkadaki ekranlara gitmiyor.' },
      { en: 'Big pictures are shrunk when picked, so the profile opens fast.', tr: 'Büyük görseller seçilirken küçültülüyor, profil hızlı açılıyor.' },
      {
        en: 'Updates install by themselves on macOS and Windows instead of sending you to the release page.',
        tr: 'Güncellemeler macOS ve Windows’ta seni sürüm sayfasına göndermek yerine kendiliğinden kuruluyor.',
      },
    ],
  },
];

const SEEN_KEY = 'vulgr.whatsNewSeen';
/** When this version's notes were first seen, and whether the sidebar reminder was dismissed. */
const SEEN_AT_KEY = 'vulgr.whatsNewSeenAt';
const REMINDER_OFF_KEY = 'vulgr.whatsNewReminderOff';
/** How long after an update the sidebar keeps a "What's new" line, in case the notes were closed by accident. */
const REMINDER_DAYS = 7;

/** Dispatched on window to open the release notes from anywhere (sidebar, settings). */
export const OPEN_WHATS_NEW_EVENT = 'vulgr:open-whats-new';
export const openWhatsNew = () => window.dispatchEvent(new Event(OPEN_WHATS_NEW_EVENT));

/** -1 / 0 / 1 for semver-ish versions ("0.3.9-beta" < "0.3.10" ; a pre-release sorts before its release). */
export function compareVersions(a: string, b: string): number {
  const [coreA, preA = ''] = a.split('-');
  const [coreB, preB = ''] = b.split('-');
  const pa = coreA.split('.').map(Number);
  const pb = coreB.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return Math.sign(d);
  }
  if (preA === preB) return 0;
  if (!preA) return 1;
  if (!preB) return -1;
  return preA < preB ? -1 : 1;
}

/** Notes for this version and older, newest first (notes written ahead of a release stay hidden). */
export const notesUpTo = (version: string) => RELEASE_NOTES.filter((n) => compareVersions(n.version, version) <= 0);

const readSeen = (): string | null => {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
};

/** Whether this version's notes haven't been opened yet (true once after every update). */
export function hasUnseenNotes(version: string): boolean {
  return readSeen() !== version;
}

/** A release's GitHub notes (short "Title. Details" lines) as an entry the sheet can show. */
export function noteFromRelease(version: string, lines: string[]): ReleaseNote {
  const text = (s: string): Text => ({ en: s, tr: s });
  return {
    version,
    date: new Date().toISOString().slice(0, 10),
    title: text(`Vulgr ${version}`),
    highlights: lines.map((line) => {
      const cut = line.indexOf('. ');
      const title = cut > 0 && cut < 60 ? line.slice(0, cut) : line;
      const body = cut > 0 && cut < 60 ? line.slice(cut + 2) : '';
      return { kind: 'new' as const, icon: 'sparkle' as const, title: text(title), body: text(body) };
    }),
  };
}

export function markNotesSeen(version: string): void {
  try {
    if (localStorage.getItem(SEEN_KEY) !== version) localStorage.setItem(SEEN_AT_KEY, String(Date.now()));
    localStorage.setItem(SEEN_KEY, version);
  } catch {}
}

/** Whether the sidebar should still offer this version's notes: within a week of the update and not dismissed. */
export function showNotesReminder(version: string): boolean {
  try {
    if (localStorage.getItem(REMINDER_OFF_KEY) === version) return false;
    if (localStorage.getItem(SEEN_KEY) !== version) return true;
    const at = Number(localStorage.getItem(SEEN_AT_KEY) || 0);
    return Date.now() - at < REMINDER_DAYS * 86_400_000;
  } catch {
    return false;
  }
}

export function dismissNotesReminder(version: string): void {
  try {
    localStorage.setItem(REMINDER_OFF_KEY, version);
  } catch {}
}
