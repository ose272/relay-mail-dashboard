import {FeatureControls,type FeatureFlags} from '../components/FeatureControls';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, MailOpen, Search, Star, Send, ArrowLeft } from 'lucide-react';
import { InboxThread, ThreadTag } from '../types/maildash';
import { InboxIcon } from '../components/ui/BrandIcons';
import { api } from '../lib/api';
import {
  Avatar,
  MetricCard,
  PortfolioPillButton,
  StatusBadge,
  SurfacePanel,
} from '../components/ui/DesignSystem';

interface InboxPageProps {
  features:FeatureFlags;
  onFeatureChange:(flags:Partial<FeatureFlags>)=>Promise<void>;
  conversationLoadingId:string;
  onLoadOlder:(id:string)=>void;
  onSync: (includeSent?:boolean) => Promise<void>;
  threads: InboxThread[];
  selectedThreadId: string;
  onSelectThread: (id: string) => void;
  onSendReply: (threadId: string, body: string) => Promise<unknown>;
  onUpdateThreadTag: (threadId: string, tag: ThreadTag) => void;
  onToggleStar: (threadId: string) => void;
  onToggleArchive: (threadId: string) => void;
  onToggleRead: (threadId: string) => void;
}

type InboxFilter = 'All' | 'Unread' | 'Interested' | 'Starred' | 'Archived';

export const InboxPage: React.FC<InboxPageProps> = ({
  onSync, conversationLoadingId,onLoadOlder,features,onFeatureChange,
  threads,
  selectedThreadId,
  onSelectThread,
  onSendReply,
  onUpdateThreadTag,
  onToggleStar,
  onToggleArchive,
  onToggleRead,
}) => {
  const [filter, setFilter] = useState<InboxFilter>('All');
  const [includeSent,setIncludeSent]=useState(true);
  const [isMobile,setIsMobile]=useState(()=>window.matchMedia('(max-width:1023px)').matches);
  const [mobileThreadOpen,setMobileThreadOpen]=useState(()=>window.location.hash.startsWith('#conversation/'));
  const listRef=useRef<HTMLDivElement>(null),readerRef=useRef<HTMLDivElement>(null);
  const inboxPosition=useRef({page:0,list:0}),lastHandledRoute=useRef(window.location.hash);
  const routeId=()=>{try{return window.location.hash.startsWith('#conversation/')?decodeURIComponent(window.location.hash.slice(14)):'';}catch{return '';}};
  useEffect(()=>{const media=window.matchMedia('(max-width:1023px)');const change=()=>setIsMobile(media.matches);media.addEventListener('change',change);return()=>media.removeEventListener('change',change);},[]);
  const restoreInbox=()=>{setMobileThreadOpen(false);requestAnimationFrame(()=>{if(listRef.current)listRef.current.scrollTop=inboxPosition.current.list;window.scrollTo({top:inboxPosition.current.page,behavior:'instant'});});};
  useEffect(()=>{const route=()=>{const hash=window.location.hash;if(lastHandledRoute.current===hash)return;lastHandledRoute.current=hash;const id=routeId();if(id){setMobileThreadOpen(true);onSelectThread(id);}else if(hash==='#inbox' || !hash)restoreInbox();else setMobileThreadOpen(false);};window.addEventListener('popstate',route);window.addEventListener('hashchange',route);return()=>{window.removeEventListener('popstate',route);window.removeEventListener('hashchange',route);};},[onSelectThread]);
  const openConversation=(id:string)=>{if(isMobile){inboxPosition.current={page:window.scrollY,list:listRef.current?.scrollTop || 0};window.history.pushState({...window.history.state,relayConversation:true},'', '#conversation/'+encodeURIComponent(id));lastHandledRoute.current=window.location.hash;setMobileThreadOpen(true);}onSelectThread(id);};
  const backToInbox=()=>{restoreInbox();if(window.history.state?.relayConversation)window.history.back();else window.history.replaceState({...window.history.state,relayConversation:false},'','#inbox');};
  useEffect(()=>{if(isMobile && mobileThreadOpen)requestAnimationFrame(()=>{readerRef.current?.scrollIntoView({block:'start',behavior:'instant'});readerRef.current?.focus({preventScroll:true});});},[isMobile,mobileThreadOpen]);
  const [searchQuery, setSearchQuery] = useState('');
  const [replyText, setReplyText] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const replyDrafts=useRef<Record<string,string>>({});
  const [sending,setSending]=useState(false), [syncing,setSyncing]=useState(false);

  const filteredThreads = useMemo(() => {
    return threads.filter((t) => {
      if (filter === 'Archived') {
        if (!t.archived) return false;
      } else {
        if (t.archived) return false;
        if (filter === 'Unread' && !t.unread) return false;
        if (filter === 'Interested' && t.tag !== 'Interested') return false;
        if (filter === 'Starred' && !t.starred) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          t.contactName.toLowerCase().includes(q) ||
          t.contactEmail.toLowerCase().includes(q) ||
          t.company.toLowerCase().includes(q) ||
          t.subject.toLowerCase().includes(q) ||
          t.snippet.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [threads, filter, searchQuery]);
  const allVisibleSelected = filteredThreads.length > 0 && filteredThreads.every(thread => selectedIds.includes(thread.id));
  const toggleSelected = (id:string) => setSelectedIds(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]);
  const deleteSelected = async () => {
    if (!selectedIds.length || deleting) return;
    if (!window.confirm(`Move ${selectedIds.length} conversation${selectedIds.length === 1 ? '' : 's'} to Gmail Trash?`)) return;
    setDeleting(true);
    setDeleteError('');
    try {
      const result = await api('threads/trash', { ids: selectedIds, confirmation: 'TRASH' });
      const failed = (result.results || []).filter((item:any) => !item.ok);
      const failedIds = failed.map((item:any) => item.id);
      setSelectedIds(failedIds);
      if (selectedThreadId && selectedIds.includes(selectedThreadId) && !failedIds.includes(selectedThreadId)) onSelectThread('');
      await onSync(includeSent);
      if (failed.length) setDeleteError(`${failed.length} conversation${failed.length === 1 ? '' : 's'} still need review. ${failed[0].error || 'Gmail did not confirm the move.'}`);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Gmail did not confirm the Trash action.');
    } finally { setDeleting(false); }
  };

  const activeThread =
    filteredThreads.find((t) => t.id === (isMobile && mobileThreadOpen && routeId()?routeId():selectedThreadId)) ??
    filteredThreads[0] ??
    null;

  const unreadCount = threads.filter((t) => t.unread && !t.archived).length;
  const interestedCount = threads.filter(
    (t) => t.tag === 'Interested' && !t.archived
  ).length;
  const followUpCount = threads.filter(
    (t) => t.tag === 'Follow up' && !t.archived
  ).length;

  const getTagTone = (tag: ThreadTag) => {
    switch (tag) {
      case 'Interested':
        return 'success';
      case 'Question':
        return 'brand';
      case 'Follow up':
        return 'warning';
      case 'Not now':
        return 'neutral';
    }
  };

  useEffect(()=>{if((!isMobile || mobileThreadOpen) && activeThread && activeThread.id !== selectedThreadId)onSelectThread(activeThread.id);},[activeThread?.id,selectedThreadId,isMobile,mobileThreadOpen]);
  useEffect(()=>{setReplyText(replyDrafts.current[activeThread?.id || ''] || '');},[activeThread?.id]);
  const handleReplySubmit=async(e:React.FormEvent)=>{e.preventDefault();if(!activeThread || !replyText.trim() || sending)return;setSending(true);try{await onSendReply(activeThread.id,replyText.trim());replyDrafts.current[activeThread.id]='';setReplyText('');}catch{}finally{setSending(false);}};
  return (
    <div className="space-y-6">
      <div className={mobileThreadOpen?'hidden lg:contents':'contents'}>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-[28px] sm:text-[32px] font-semibold text-[var(--color-text)] tracking-[-0.8px] leading-[1.25]">
            Unified inbox
          </h1>
          <p className="text-[14px] text-[var(--color-muted)] mt-1">
            Check replies and bounces across your connected accounts. New replies appear as each account finishes.
          </p>
        </div>

        <div className="flex flex-col gap-2 items-start sm:items-end">
        <label className="text-[12px] text-[var(--color-muted)] flex items-center gap-2"><input type="checkbox" checked={includeSent} disabled={syncing} onChange={e=>setIncludeSent(e.target.checked)}/>Include replies sent from Gmail/mobile</label>
        <FeatureControls mode="spam" disabled={syncing} features={features} onChange={onFeatureChange}/>
        <PortfolioPillButton
          variant="secondary"
          size="md"
          disabled={syncing}
          onClick={async()=>{setSyncing(true);setDeleteError('');try{await onSync(includeSent);}catch(error){setDeleteError(error instanceof Error?error.message:'Inbox sync failed. Retry the sync.');}finally{setSyncing(false);}}}
        >
          {syncing ? 'Syncing…' : 'Sync connected inboxes'}
        </PortfolioPillButton>
        </div>
      </div>

      {/* Summary Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-6">
        <MetricCard
          label="CONVERSATIONS"
          value={threads.filter((t) => !t.archived).length}
          subtitle="Since midnight · Africa/Lagos"
          icon={<InboxIcon size={20} />}
          active={filter === 'All'}
          onClick={() => setFilter('All')}
        />
        <MetricCard
          label="UNREAD"
          value={unreadCount}
          subtitle="Awaiting review"
          icon={<InboxIcon size={20} />}
          active={filter === 'Unread'}
          onClick={() => setFilter('Unread')}
        />
        <MetricCard
          label="INTERESTED"
          value={interestedCount}
          subtitle="Positive buyer intent"
          icon={<InboxIcon size={20} />}
          active={filter === 'Interested'}
          onClick={() => setFilter('Interested')}
        />
        <MetricCard
          label="FOLLOW UP"
          value={followUpCount}
          subtitle="Tagged for follow-up"
          icon={<InboxIcon size={20} />}
          onClick={() => setFilter('All')}
        />
      </div>

      </div>
      {/* Main Split Inbox Panel */}
      <SurfacePanel className="overflow-hidden">
        {deleteError && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border-b border-red-200 bg-red-50 px-6 py-4 text-sm text-red-800"><span>{deleteError}</span><div className="flex gap-3"><button type="button" className="underline" onClick={()=>{if(selectedIds.length)void deleteSelected();else void onSync(includeSent).catch(error=>setDeleteError(error instanceof Error?error.message:'Inbox sync failed.'));}}>{selectedIds.length?'Retry selected moves':'Retry inbox sync'}</button><button type="button" className="underline" onClick={()=>setDeleteError('')}>Dismiss</button></div></div>}
        {/* Filter & Search Toolbar */}
        <div className={`${mobileThreadOpen?'hidden lg:flex':'flex'} px-6 py-4 border-b border-[var(--color-border)] flex-col md:flex-row md:items-center md:justify-between gap-3`}>
          <div className="flex items-center gap-1 p-1 rounded-[10px] bg-[var(--color-subtle)] overflow-x-auto">
            {(
              ['All', 'Unread', 'Interested', 'Starred', 'Archived'] as InboxFilter[]
            ).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3 py-1.5 rounded-[7px] text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  filter === tab
                    ? 'bg-[var(--color-surface)] text-[var(--color-brand)] shadow-xs'
                    : 'text-[var(--color-muted)] hover:text-[var(--color-text)]'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-[290px]">
            <Search
              size={15}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--color-muted)]"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search contact, company, or subject..."
              className="w-full h-[38px] pl-9 pr-3.5 rounded-[10px] border border-[var(--color-border)] bg-[var(--color-canvas)] text-[12px] text-[var(--color-text)] placeholder:text-[var(--color-muted)] focus:outline-none focus:border-[var(--color-brand)]"
            />
          </div>
          <div className="flex items-center gap-3 text-[12px]">
            <label className="inline-flex items-center gap-2 whitespace-nowrap">
              <input type="checkbox" checked={allVisibleSelected} onChange={e=>setSelectedIds(e.target.checked?filteredThreads.map(thread=>thread.id):[])} />
              Select all visible
            </label>
            <button type="button" className="text-red-700 disabled:opacity-40" disabled={!selectedIds.length||deleting} onClick={()=>void deleteSelected()}>
              {deleting?'Moving…':`Move to Trash${selectedIds.length?` (${selectedIds.length})`:''}`}
            </button>
          </div>
        </div>

        {/* 2-Pane Reader */}
        <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[540px]">
          {/* Thread List */}
          <div ref={listRef} aria-label="Inbox conversations" className={`${mobileThreadOpen?'hidden lg:block':'block'} lg:col-span-5 border-b lg:border-b-0 lg:border-r border-[var(--color-border)] divide-y divide-[var(--color-border)] max-h-[600px] overflow-y-auto`}>
            {filteredThreads.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-[14px] font-semibold text-[var(--color-text)]">
                  No matching conversations
                </p>
                <p className="text-[12px] text-[var(--color-muted)]">
                  Try clearing your search or switching inbox filters.
                </p>
              </div>
            ) : (
              filteredThreads.map((thr) => {
                const selected = activeThread?.id === thr.id;
                return (
                  <button
                    key={thr.id}
                    aria-current={selected?'true':undefined}
                    type="button"
                    onClick={() => openConversation(thr.id)}
                    className={`relative w-full px-5 py-4 text-left transition-colors cursor-pointer flex items-start gap-3.5 ${
                      selected
                        ? 'bg-[var(--color-tint)]/65'
                        : 'hover:bg-[var(--color-subtle)]/60'
                    }`}
                  >
                    <input type="checkbox" aria-label={`Select ${thr.contactName}`} checked={selectedIds.includes(thr.id)} onClick={e=>e.stopPropagation()} onChange={()=>toggleSelected(thr.id)} className="mt-1 h-4 w-4 shrink-0" />
                    {selected && (
                      <span
                        className="absolute left-0 top-3 bottom-3 w-[3px] rounded-r-full bg-[var(--color-brand)]"
                        aria-hidden="true"
                      />
                    )}
                    <Avatar src={thr.avatarUrl} name={thr.contactName} size={38} />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-[13px] truncate ${
                            thr.unread
                              ? 'font-semibold text-[var(--color-text)]'
                              : 'font-medium text-[var(--color-text)]'
                          }`}
                        >
                          {thr.contactName}
                        </span>
                        <span className="text-[11px] text-[var(--color-muted)] tabular-nums shrink-0">
                          {thr.timestamp}
                        </span>
                      </div>
                      <p className="text-[12px] font-medium text-[var(--color-text)] truncate">
                        {thr.subject}
                      </p>
                      <p className="text-[12px] text-[var(--color-muted)] truncate">
                        {thr.snippet}
                      </p>
                      <div className="pt-1 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[var(--color-muted)] truncate">
                          {thr.company} · {thr.accountEmail}
                        </span>
                        <StatusBadge
                          label={thr.tag}
                          tone={getTagTone(thr.tag)}
                        />
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Conversation Detail & Reply Composer */}
          <div ref={readerRef} role="region" tabIndex={-1} aria-label="Conversation reader" className={`${mobileThreadOpen?'flex':'hidden lg:flex'} scroll-mt-[104px] lg:col-span-7 flex-col justify-between bg-[var(--color-surface)]`}>
            <div className="lg:hidden p-4 border-b border-[var(--color-border)]"><button type="button" className="flex items-center gap-2 text-[13px] font-medium" onClick={backToInbox}><ArrowLeft size={16}/>Back to inbox</button></div>
            {activeThread ? (
              <>
                <div>
                  {/* Thread Header */}
                  <div className="px-6 py-5 border-b border-[var(--color-border)] flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <Avatar
                        src={activeThread.avatarUrl}
                        name={activeThread.contactName}
                        size={44}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h2 className="text-[16px] font-semibold text-[var(--color-text)]">
                            {activeThread.contactName}
                          </h2>
                          <span className="text-[12px] text-[var(--color-muted)]">
                            &lt;{activeThread.contactEmail}&gt;
                          </span>
                        </div>
                        <p className="text-[12px] text-[var(--color-muted)] mt-0.5">
                          {activeThread.role} at {activeThread.company} · Plan:{' '}
                          <span className="text-[var(--color-text)] font-medium">
                            {activeThread.planName}
                          </span>
                        </p>
                        <p className="text-[13px] font-medium text-[var(--color-text)] mt-2">
                          {activeThread.subject}
                        </p>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        value={activeThread.tag}
                        onChange={(e) =>
                          onUpdateThreadTag(
                            activeThread.id,
                            e.target.value as ThreadTag
                          )
                        }
                        aria-label="Conversation status tag"
                        className="h-8 px-2.5 rounded-[8px] border border-[var(--color-border)] bg-[var(--color-subtle)] text-[11px] font-medium text-[var(--color-text)] focus:outline-none focus:border-[var(--color-brand)] cursor-pointer"
                      >
                        <option value="Interested">Interested</option>
                        <option value="Question">Question</option>
                        <option value="Follow up">Follow up</option>
                        <option value="Not now">Not now</option>
                      </select>

                      <button
                        type="button"
                        onClick={() => onToggleStar(activeThread.id)}
                        className={`w-8 h-8 rounded-[8px] border border-[var(--color-border)] inline-flex items-center justify-center transition-colors cursor-pointer ${
                          activeThread.starred
                            ? 'bg-[var(--color-warningTint)] text-[var(--color-warning)]'
                            : 'bg-[var(--color-surface)] text-[var(--color-muted)] hover:text-[var(--color-text)]'
                        }`}
                        title="Star conversation"
                        aria-label="Star conversation"
                      >
                        <Star
                          size={14}
                          fill={activeThread.starred ? 'currentColor' : 'none'}
                        />
                      </button>

                      <button
                        type="button"
                        onClick={() => onToggleRead(activeThread.id)}
                        className="w-8 h-8 rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-muted)] hover:text-[var(--color-text)] inline-flex items-center justify-center transition-colors cursor-pointer"
                        title={
                          activeThread.unread ? 'Mark as read' : 'Mark as unread'
                        }
                        aria-label="Toggle read status"
                      >
                        <MailOpen size={14} />
                      </button>

                      <button
                        type="button"
                        onClick={() => onToggleArchive(activeThread.id)}
                        className="w-8 h-8 rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-muted)] hover:text-[var(--color-text)] inline-flex items-center justify-center transition-colors cursor-pointer"
                        title={
                          activeThread.archived
                            ? 'Restore to inbox'
                            : 'Archive thread'
                        }
                        aria-label="Archive thread"
                      >
                        <Archive size={14} />
                      </button>
                    </div>
                  </div>

                  <div className="px-6 py-3 flex flex-wrap items-center gap-3 border-b border-[var(--color-border)] text-[12px] text-[var(--color-muted)]">
                    <button type="button" className="underline" disabled={conversationLoadingId===activeThread.id} onClick={()=>onSelectThread(activeThread.id)}>Refresh conversation</button>
                    {activeThread.historyBeforeUid && <button type="button" className="underline" disabled={conversationLoadingId===activeThread.id} onClick={()=>onLoadOlder(activeThread.id)}>Load older messages</button>}
                    {conversationLoadingId===activeThread.id && <span role="status">Loading Gmail conversation from both sides…</span>}
                  </div>
                  {/* Message History */}
                  <div className="p-6 space-y-4 max-h-[340px] overflow-y-auto">
                    {activeThread.messages.map((msg) => (
                      <div
                        key={msg.id}
                        className={`rounded-[14px] p-4 border ${
                          msg.isOutbound
                            ? 'bg-[var(--color-subtle)]/70 border-[var(--color-border)]'
                            : 'bg-[var(--color-tint)]/45 border-[var(--color-brand)]/20'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <div className="text-[12px] font-semibold text-[var(--color-text)]">
                            {msg.senderName}{' '}
                            <span className="font-normal text-[var(--color-muted)]">
                              ({msg.senderEmail})
                            </span>
                          </div>
                          <span className="text-[11px] text-[var(--color-muted)] tabular-nums">
                            {msg.timestamp}
                          </span>
                        </div>
                        <p className="text-[13px] text-[var(--color-text)] whitespace-pre-line leading-[1.55]">
                          {msg.body}
                          {msg.sendState && !['sent','received'].includes(msg.sendState) && <span className="block mt-2 text-[var(--color-warning)]">Delivery status: {msg.sendState}. Check the sender’s Sent folder before retrying.</span>}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Reply Composer */}
                <form
                  onSubmit={handleReplySubmit}
                  className="p-5 border-t border-[var(--color-border)] bg-[var(--color-canvas)]/45 space-y-3"
                >
                  <div className="flex items-center justify-between text-[11px] text-[var(--color-muted)]">
                    <span>
                      Replying from{' '}
                      <strong className="font-medium text-[var(--color-text)]">
                        {activeThread.accountEmail}
                      </strong>
                    </span>
                    <span>To: {activeThread.contactEmail}</span>
                  </div>
                  <textarea
                    rows={3}
                    value={replyText}
                    onChange={(e) => {setReplyText(e.target.value);if(activeThread)replyDrafts.current[activeThread.id]=e.target.value;}}
                    placeholder={`Write a reply to ${activeThread.contactName}...`}
                    className="w-full p-3.5 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface)] text-[13px] text-[var(--color-text)] placeholder:text-[var(--color-muted)] focus:outline-none focus:border-[var(--color-brand)] resize-none"
                  />
                  <div className="flex items-center justify-end gap-3">
                    <PortfolioPillButton
                      type="submit"
                      variant="primary"
                      size="md"
                      disabled={sending || !replyText.trim()}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Send size={13} />
                        Send reply
                      </span>
                    </PortfolioPillButton>
                  </div>
                </form>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center p-12 text-center">
                <div className="space-y-2">
                  <p className="text-[15px] font-semibold text-[var(--color-text)]">
                    Select a conversation
                  </p>
                  <p className="text-[12px] text-[var(--color-muted)]">
                    Choose a thread from the left list to read messages and reply.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </SurfacePanel>
    </div>
  );
};

export default InboxPage;
