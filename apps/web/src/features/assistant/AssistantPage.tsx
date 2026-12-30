import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useSearchParams } from "react-router-dom";
import {
  Archive,
  ArchiveRestore,
  AudioLines,
  Bot,
  Check,
  ChevronDown,
  Copy,
  Ellipsis,
  Link2,
  LoaderCircle,
  MessageSquarePlus,
  Mic,
  MicOff,
  Pin,
  Share2,
  Send,
  Square,
  StopCircle,
  Trash2,
  X,
} from "lucide-react";
import { apiRequest, ApiError, buildApiUrl, getCsrfToken } from "../../lib/api";
import { setAssistantStatus } from "../../lib/assistantStatus";
import { markdownToSpeech } from "../../lib/markdownToSpeech";
import {
  applySpeechOptions,
  cancelSpeech,
  resolveSpeechOptions,
  shouldSpeakResponse,
} from "../../lib/speechControls";
import { VoiceTranscriptSession } from "../../lib/voiceTranscript";
import {
  getSpeechRecognitionConstructor,
  type SpeechRecognitionLike,
} from "../../lib/speechRecognition";
import type { Conversation, Message, UserPreferences } from "../../types";

const STREAM_REQUEST_TIMEOUT_MS = 130_000;

export function AssistantPage({ voiceMode = false }: { voiceMode?: boolean }) {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedId = searchParams.get("conversation");
  const [showArchived, setShowArchived] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState("");
  const [shareConversationId, setShareConversationId] = useState<string | null>(null);
  const [shareEmailInput, setShareEmailInput] = useState("");
  const [editedShareEmails, setEditedShareEmails] = useState<string[] | null>(null);
  const [shareNotice, setShareNotice] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const transcriptSessionRef = useRef<VoiceTranscriptSession | null>(null);
  const sendInProgressRef = useRef(false);
  const speechSequenceRef = useRef(0);
  const messageScrollRef = useRef<HTMLDivElement>(null);
  const shouldAutoScrollRef = useRef(true);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const localMessageSequenceRef = useRef(0);
  const Recognition = getSpeechRecognitionConstructor();

  useEffect(() => {
    setAssistantStatus(
      error
        ? "error"
        : listening
          ? "listening"
          : sending
            ? "processing"
            : speaking
              ? "speaking"
              : "ready",
    );
  }, [error, listening, sending, speaking]);

  useEffect(() => () => setAssistantStatus("ready"), []);

  const conversationsQuery = useQuery({
    queryKey: ["conversations", showArchived],
    queryFn: () =>
      apiRequest<Conversation[]>(`/api/v1/conversations${showArchived ? "?archived=true" : ""}`),
  });
  const shareQuery = useQuery({
    queryKey: ["conversation-share", shareConversationId],
    enabled: Boolean(shareConversationId),
    queryFn: () =>
      apiRequest<{ emails: string[] }>(`/api/v1/conversations/${shareConversationId}/share`),
  });
  const preferencesQuery = useQuery({
    queryKey: ["preferences"],
    queryFn: () => apiRequest<UserPreferences>("/api/v1/preferences"),
  });
  const activeConversationId =
    selectedId ?? (voiceMode ? null : conversationsQuery.data?.[0]?.id) ?? null;
  const messagesQuery = useQuery({
    queryKey: ["messages", activeConversationId],
    enabled: Boolean(activeConversationId),
    queryFn: () => apiRequest<Message[]>(`/api/v1/conversations/${activeConversationId}/messages`),
  });

  useEffect(() => {
    const messageScroll = messageScrollRef.current;
    if (messageScroll && shouldAutoScrollRef.current) {
      messageScroll.scrollTop = messageScroll.scrollHeight;
    }
  }, [activeConversationId, messages, messagesQuery.data]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      transcriptSessionRef.current?.cancel();
      recognitionRef.current?.abort();
      cancelSpeech(window.speechSynthesis);
    };
  }, []);

  const updateConversation = useMutation({
    mutationFn: ({
      id,
      update,
    }: {
      id: string;
      update: { pinned?: boolean; archived?: boolean };
    }) =>
      apiRequest(`/api/v1/conversations/${id}`, {
        method: "PATCH",
        body: JSON.stringify(update),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["conversations"] });
      setActionNotice("Conversation updated.");
    },
    onError: () => setActionNotice("The conversation could not be updated."),
  });
  const deleteConversation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/v1/conversations/${id}`, { method: "DELETE" }),
    onSuccess: async (_result, id) => {
      if (id === activeConversationId) {
        setMessages([]);
        setSearchParams(
          (current) => {
            const next = new URLSearchParams(current);
            next.delete("conversation");
            return next;
          },
          { replace: true },
        );
      }
      await queryClient.invalidateQueries({ queryKey: ["conversations"] });
      setActionNotice("Conversation deleted.");
    },
    onError: () => setActionNotice("The conversation could not be deleted."),
  });
  const saveShareEmails = useMutation({
    mutationFn: ({ id, emails }: { id: string; emails: string[] }) =>
      apiRequest<{ emails: string[] }>(`/api/v1/conversations/${id}/share`, {
        method: "PUT",
        body: JSON.stringify({ emails }),
      }),
    onSuccess: (result, variables) => {
      queryClient.setQueryData(["conversation-share", variables.id], result);
      setEditedShareEmails(null);
      setShareNotice("Approved email access saved.");
    },
    onError: () => setShareNotice("Approved email access could not be saved."),
  });
  const revokeShareAccess = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/v1/conversations/${id}/share`, { method: "DELETE" }),
    onSuccess: (_result, id) => {
      queryClient.setQueryData(["conversation-share", id], { emails: [] });
      setEditedShareEmails([]);
      setShareNotice("All shared access has been revoked.");
    },
    onError: () => setShareNotice("Shared access could not be revoked."),
  });

  function selectConversation(id: string | null) {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (id) next.set("conversation", id);
        else next.delete("conversation");
        return next;
      },
      { replace: true },
    );
  }

  function openShareDialog(id: string) {
    setShareConversationId(id);
    setShareEmailInput("");
    setEditedShareEmails(null);
    setShareNotice("");
  }

  function updateApprovedEmails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = shareEmailInput.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setShareNotice("Enter a valid email address.");
      return;
    }
    const currentEmails = editedShareEmails ?? shareQuery.data?.emails ?? [];
    if (currentEmails.includes(email)) {
      setShareNotice("That email already has access.");
      return;
    }
    setEditedShareEmails([...currentEmails, email]);
    setShareEmailInput("");
    setShareNotice("Save access to apply this invitation.");
  }

  async function copyConversationLink(id: string, knownEmails?: string[]) {
    try {
      const emails =
        knownEmails ??
        (await apiRequest<{ emails: string[] }>(`/api/v1/conversations/${id}/share`)).emails;
      if (!emails.length) {
        openShareDialog(id);
        setShareNotice("Approve at least one email before copying a share link.");
        return;
      }
      const link = new URL(`/shared/${id}`, window.location.origin).toString();
      await navigator.clipboard.writeText(link);
      setActionNotice(
        "Private share link copied. Only approved, Google-verified emails can open it.",
      );
      setShareNotice("Link copied. Only approved, Google-verified emails can open it.");
    } catch {
      setActionNotice("The share link could not be copied. Check clipboard permissions.");
      setShareNotice("The share link could not be copied. Check clipboard permissions.");
    }
  }

  async function shareConversationLink() {
    if (!shareConversationId || !shareQuery.data?.emails.length) {
      setShareNotice("Approve and save at least one email before sharing this link.");
      return;
    }
    if (
      editedShareEmails &&
      JSON.stringify(editedShareEmails) !== JSON.stringify(shareQuery.data.emails)
    ) {
      setShareNotice("Save your email access changes before sharing the link.");
      return;
    }
    const url = new URL(`/shared/${shareConversationId}`, window.location.origin).toString();
    try {
      if (navigator.share) {
        await navigator.share({ title: "Shared JARVIS conversation", url });
        setShareNotice("Share sheet opened.");
      } else {
        await copyConversationLink(shareConversationId, shareQuery.data.emails);
      }
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setShareNotice("The conversation could not be shared. Try copying the link instead.");
    }
  }

  async function createConversation(clearMessages = true): Promise<string> {
    shouldAutoScrollRef.current = true;
    const conversation = await apiRequest<Conversation>("/api/v1/conversations", {
      method: "POST",
      body: JSON.stringify({}),
    });
    selectConversation(conversation.id);
    if (clearMessages) setMessages([]);
    await queryClient.invalidateQueries({ queryKey: ["conversations"] });
    return conversation.id;
  }

  async function sendMessage(event?: FormEvent<HTMLFormElement>, retryContent?: string) {
    event?.preventDefault();
    const content = (retryContent ?? draft).trim();
    if (!content || sendInProgressRef.current) return;
    sendInProgressRef.current = true;
    shouldAutoScrollRef.current = true;
    if (listening) {
      transcriptSessionRef.current?.cancel();
      recognitionRef.current?.stop();
    }
    setDraft("");
    setError("");
    setSending(true);
    const now = new Date().toISOString();
    const localMessageId = ++localMessageSequenceRef.current;
    const userMessage: Message = {
      id: `local-user-${localMessageId}`,
      role: "user",
      content,
      status: "complete",
      createdAt: now,
    };
    const assistantMessage: Message = {
      id: `local-assistant-${localMessageId}`,
      role: "assistant",
      content: "",
      status: "streaming",
      createdAt: now,
    };
    setMessages((current) => [
      ...(current.length ? current : (messagesQuery.data ?? [])),
      userMessage,
      assistantMessage,
    ]);
    let activeId = selectedId ?? conversationsQuery.data?.[0]?.id ?? null;

    let requestTimedOut = false;
    let timeoutId: number | undefined;
    try {
      const conversationId = activeId ?? (await createConversation(false));
      activeId = conversationId;
      const controller = new AbortController();
      abortRef.current = controller;
      timeoutId = window.setTimeout(() => {
        requestTimedOut = true;
        controller.abort();
      }, STREAM_REQUEST_TIMEOUT_MS);
      const response = await fetch(
        buildApiUrl(`/api/v1/conversations/${conversationId}/messages`),
        {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": getCsrfToken() ?? "" },
          body: JSON.stringify({ content }),
          signal: controller.signal,
        },
      );

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        throw new Error(payload?.error?.message ?? `The request failed (${response.status}).`);
      }
      if (!response.body) throw new Error("The server did not provide a response stream.");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let pending = "";
      let responseText = "";
      let streamError = "";
      let streamCompleted = false;

      const processBlock = (block: string) => {
        let eventName = "message";
        const dataLines: string[] = [];
        for (const line of block.split(/\r?\n/)) {
          if (line.startsWith("event:")) eventName = line.slice(6).trim();
          else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
        }
        if (!dataLines.length) return;
        const payload = JSON.parse(dataLines.join("\n")) as {
          delta?: string;
          code?: string;
          message?: string;
          done?: boolean;
        };
        if (eventName === "error") {
          streamError = payload.message ?? "The response stream failed.";
          return;
        }
        if (payload.done) {
          streamCompleted = true;
          return;
        }
        if (payload.delta) {
          responseText += payload.delta;
          setMessages((current) =>
            current.map((message) =>
              message.id === assistantMessage.id ? { ...message, content: responseText } : message,
            ),
          );
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        pending += decoder.decode(value, { stream: true });
        const blocks = pending.split(/\r?\n\r?\n/);
        pending = blocks.pop() ?? "";
        for (const block of blocks) processBlock(block);
      }
      pending += decoder.decode();
      if (pending.trim()) processBlock(pending);

      if (!streamCompleted && !streamError) {
        streamError = "The response ended before it completed. Please retry.";
      }
      if (streamError) throw new Error(streamError);
      setMessages((current) =>
        current.map((message) =>
          message.id === assistantMessage.id ? { ...message, status: "complete" } : message,
        ),
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["messages", conversationId] }),
        queryClient.invalidateQueries({ queryKey: ["conversations"] }),
      ]);
      if (shouldSpeakResponse(preferencesQuery.data?.autoSpeak ?? false, voiceMode, responseText)) {
        speak(responseText);
      }
    } catch (cause) {
      const connectionFailure =
        cause instanceof TypeError ||
        (cause instanceof ApiError &&
          (cause.code === "API_UNAVAILABLE" || cause.code === "REQUEST_TIMEOUT"));
      if (connectionFailure || requestTimedOut) setDraft(content);
      if (cause instanceof DOMException && cause.name === "AbortError" && !requestTimedOut) {
        setMessages([]);
      } else {
        setError(
          requestTimedOut
            ? "The assistant request timed out. Check your conversation history before retrying."
            : cause instanceof TypeError
              ? "The API is temporarily unavailable. Check that the server is running, then retry."
              : cause instanceof Error
                ? cause.message
                : "The assistant could not complete that request.",
        );
        setMessages([]);
      }
      if (activeId) await queryClient.invalidateQueries({ queryKey: ["messages", activeId] });
    } finally {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      abortRef.current = null;
      sendInProgressRef.current = false;
      setSending(false);
      await queryClient.invalidateQueries({ queryKey: ["conversations"] });
      composerRef.current?.focus();
    }
  }

  function speak(text: string) {
    if (!("speechSynthesis" in window)) {
      setError(
        "Speech playback is not supported by this browser. You can still read the response here.",
      );
      return;
    }
    const spokenText = markdownToSpeech(text);
    if (!spokenText) return;
    cancelSpeech(window.speechSynthesis);
    const sequence = ++speechSequenceRef.current;
    const preferences = preferencesQuery.data;
    const utterance = new SpeechSynthesisUtterance(spokenText);
    applySpeechOptions(
      utterance,
      resolveSpeechOptions(
        preferences ?? { speechVoice: null, speechRate: 1, speechPitch: 1 },
        window.speechSynthesis.getVoices(),
        navigator.language,
      ),
    );
    utterance.onstart = () => {
      if (sequence === speechSequenceRef.current) setSpeaking(true);
    };
    utterance.onend = () => {
      if (sequence === speechSequenceRef.current) setSpeaking(false);
    };
    utterance.onerror = () => {
      if (sequence === speechSequenceRef.current) setSpeaking(false);
    };
    window.speechSynthesis.speak(utterance);
  }

  function toggleRecognition() {
    if (recognitionRef.current) {
      recognitionRef.current?.stop();
      return;
    }
    if (sendInProgressRef.current) return;
    if (!Recognition) {
      setError(
        "Speech recognition is not supported by this browser. Use the text composer instead.",
      );
      return;
    }
    cancelSpeech(window.speechSynthesis);
    setSpeaking(false);
    const recognition = new Recognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = navigator.language;
    const transcriptSession = new VoiceTranscriptSession(draft.trim(), (content) => {
      setDraft(content);
      void sendMessage(undefined, content);
    });
    transcriptSessionRef.current = transcriptSession;
    recognition.onresult = (event) => {
      const segments = [];
      for (let index = 0; index < event.results.length; index += 1) {
        segments.push({
          transcript: event.results[index][0].transcript,
          isFinal: event.results[index].isFinal,
        });
      }
      setDraft(transcriptSession.update(segments));
    };
    recognition.onerror = (event) => {
      transcriptSession.fail();
      setError(
        event.error === "not-allowed"
          ? "Microphone access was denied. You can type your message instead."
          : `Speech recognition error: ${event.error}.`,
      );
      setListening(false);
    };
    recognition.onend = () => {
      setListening(false);
      if (recognitionRef.current === recognition) recognitionRef.current = null;
      transcriptSession.finish();
    };
    recognitionRef.current = recognition;
    setError("");
    setListening(true);
    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      transcriptSession.cancel();
      setListening(false);
      setError("The microphone could not be started. Try again or use the text composer.");
    }
  }

  async function copyMessage(message: Message) {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopiedId(message.id);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      setError("Clipboard access is unavailable in this browser.");
    }
  }

  function closeConversationMenu(event: MouseEvent<HTMLButtonElement>) {
    event.currentTarget.closest("details")?.removeAttribute("open");
  }

  function requestConversationDelete(conversation: Conversation) {
    if (window.confirm(`Delete “${conversation.title}”? This cannot be undone.`)) {
      deleteConversation.mutate(conversation.id);
    }
  }

  function toggleConversationArchive(conversation: Conversation) {
    const archived = !showArchived;
    updateConversation.mutate({
      id: conversation.id,
      update: { archived },
    });
    if (archived && conversation.id === activeConversationId) {
      selectConversation(null);
      setMessages([]);
    }
  }

  const visibleMessages = messages.length ? messages : (messagesQuery.data ?? []);
  const approvedShareEmails = editedShareEmails ?? shareQuery.data?.emails ?? [];
  const shareEmailsChanged =
    editedShareEmails !== null &&
    JSON.stringify(editedShareEmails) !== JSON.stringify(shareQuery.data?.emails ?? []);

  return (
    <div className={`assistant-page ${voiceMode ? "assistant-voice-mode" : ""}`}>
      <aside className="conversation-rail">
        <div className="conversation-rail-heading">
          <div>
            <span className="eyebrow">JARVIS</span>
            <h2>Conversations</h2>
          </div>
          <button
            className="icon-button"
            onClick={() => {
              setShowArchived(false);
              void createConversation().catch(() =>
                setError("A new conversation could not be created."),
              );
            }}
            aria-label="New conversation"
          >
            <MessageSquarePlus size={17} />
          </button>
        </div>
        <button
          className="conversation-archive-toggle"
          type="button"
          onClick={() => {
            setShowArchived((current) => !current);
            selectConversation(null);
            setMessages([]);
            setActionNotice("");
          }}
        >
          {showArchived ? <ArchiveRestore size={14} /> : <Archive size={14} />}
          {showArchived ? "Active chats" : "Archived"}
        </button>
        <button
          className="conversation-new"
          onClick={() =>
            void (async () => {
              setShowArchived(false);
              await createConversation();
            })().catch(() => setError("A new conversation could not be created."))
          }
        >
          <MessageSquarePlus size={15} /> New conversation
        </button>
        <div className="conversation-list">
          {conversationsQuery.isLoading && (
            <span className="conversation-hint">Loading conversationsâ€¦</span>
          )}
          {conversationsQuery.isError && (
            <div className="conversation-hint">
              <span>Conversation history is unavailable.</span>
              <button
                className="conversation-history-retry"
                type="button"
                onClick={() => void conversationsQuery.refetch()}
              >
                Retry
              </button>
            </div>
          )}
          {conversationsQuery.data?.map((conversation) => (
            <div className="conversation-row" key={conversation.id}>
              <button
                className={`conversation-item ${activeConversationId === conversation.id ? "conversation-item-active" : ""}`}
                aria-current={activeConversationId === conversation.id ? "true" : undefined}
                onClick={() => {
                  shouldAutoScrollRef.current = true;
                  selectConversation(conversation.id);
                  setMessages([]);
                  setError("");
                }}
              >
                {conversation.pinnedAt ? (
                  <Pin className="conversation-item-pin" size={13} aria-label="Pinned" />
                ) : (
                  <span className="conversation-item-dot" />
                )}
                <span>{conversation.title}</span>
              </button>
              <details className="conversation-actions">
                <summary aria-label={`Actions for ${conversation.title}`}>
                  <Ellipsis size={17} />
                </summary>
                <div className="conversation-actions-menu">
                  <button
                    type="button"
                    onClick={(event) => {
                      closeConversationMenu(event);
                      openShareDialog(conversation.id);
                    }}
                  >
                    <Share2 size={15} /> Share with approved emails
                  </button>
                  <button
                    type="button"
                    onClick={(event) => {
                      closeConversationMenu(event);
                      requestConversationDelete(conversation);
                    }}
                  >
                    <Trash2 size={15} /> Delete
                  </button>
                  <button
                    type="button"
                    onClick={(event) => {
                      closeConversationMenu(event);
                      updateConversation.mutate({
                        id: conversation.id,
                        update: { pinned: !conversation.pinnedAt },
                      });
                    }}
                  >
                    <Pin size={15} /> {conversation.pinnedAt ? "Unpin" : "Pin"}
                  </button>
                  <button
                    type="button"
                    onClick={(event) => {
                      closeConversationMenu(event);
                      toggleConversationArchive(conversation);
                    }}
                  >
                    {showArchived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
                    {showArchived ? "Unarchive" : "Archive"}
                  </button>
                  <button
                    type="button"
                    onClick={(event) => {
                      closeConversationMenu(event);
                      void copyConversationLink(conversation.id);
                    }}
                  >
                    <Link2 size={15} /> Copy link
                  </button>
                </div>
              </details>
            </div>
          ))}
          {!conversationsQuery.isLoading && conversationsQuery.data?.length === 0 && (
            <span className="conversation-hint">
              {showArchived
                ? "No archived conversations."
                : "Your saved conversations will appear here."}
            </span>
          )}
        </div>
        {actionNotice && (
          <p className="conversation-action-notice" role="status">
            {actionNotice}
          </p>
        )}
      </aside>
      <section className="chat-workspace">
        {voiceMode && (
          <div className="voice-mode-banner">
            <AudioLines className="voice-mode-icon" size={17} />
            <div className="voice-mode-copy">
              <span>VOICE MODE</span>
              <small>
                {Recognition
                  ? "Select shared conversation history to continue with voice. Speech recognition is handled by your browser and may use its provider."
                  : "Select shared conversation history to continue here. Voice input is unavailable in this browser, but you can type below."}
              </small>
            </div>
          </div>
        )}
        <header className="chat-header">
          <div className="assistant-avatar">
            <Bot size={19} />
          </div>
          <div className="chat-header-copy">
            <strong>JARVIS</strong>
            <span>
              <i className="online-dot" /> Personal assistant
            </span>
          </div>
          <button
            className="chat-model-button"
            onClick={() =>
              setError("Model selection is not available until a provider is configured.")
            }
          >
            AI provider <ChevronDown size={13} />
          </button>
        </header>
        <div
          className={`message-scroll ${messages.length || messagesQuery.data?.length ? "message-scroll-has-messages" : ""}`}
          ref={messageScrollRef}
          onScroll={(event) => {
            const element = event.currentTarget;
            shouldAutoScrollRef.current =
              element.scrollHeight - element.scrollTop - element.clientHeight < 80;
          }}
        >
          {messagesQuery.isLoading && activeConversationId && (
            <div className="message-loading">
              <LoaderCircle size={16} /> Loading conversationâ€¦
            </div>
          )}
          {messagesQuery.isError && activeConversationId && (
            <div className="chat-history-error" role="alert">
              <span>Conversation history could not be loaded.</span>
              <button type="button" onClick={() => void messagesQuery.refetch()}>
                Retry
              </button>
            </div>
          )}
          {!messagesQuery.isLoading &&
            !messagesQuery.isError &&
            !messages.length &&
            !messagesQuery.data?.length &&
            (voiceMode ? (
              <div className="chat-welcome voice-chat-welcome">
                <button
                  type="button"
                  className={`voice-mode-control ${listening ? "voice-mode-control-active" : ""}`}
                  onClick={toggleRecognition}
                  disabled={!Recognition || sending}
                  aria-label={listening ? "Stop voice input" : "Start voice input"}
                  aria-pressed={listening}
                >
                  {listening ? <MicOff size={23} /> : <Mic size={23} />}
                  <span>{!Recognition ? "Unavailable" : listening ? "Listeningâ€¦" : "Speak"}</span>
                </button>
                <span className="eyebrow">VOICE ASSISTANT</span>
                <h1>{listening ? "Iâ€™m listening." : "Speak to JARVIS"}</h1>
                <p>
                  {!Recognition
                    ? "Voice input is not supported here. Type a message below instead."
                    : listening
                      ? "Say what you need. JARVIS will send the transcript when listening ends."
                      : "Tap the microphone and speak naturally. JARVIS sends the transcript when you finish."}
                </p>
              </div>
            ) : (
              <div className="chat-welcome">
                <div className="welcome-orb">
                  <Bot size={30} />
                </div>
                <span className="eyebrow">YOUR AI ASSISTANT</span>
                <h1>Where should we begin?</h1>
                <p>Ask a question, explore an idea, or work through your next step.</p>
                <div className="prompt-chips">
                  <button onClick={() => setDraft("Help me plan my priorities for today.")}>
                    Plan my day <ArrowIcon />
                  </button>
                  <button
                    onClick={() => setDraft("Help me break a complex problem into smaller steps.")}
                  >
                    Break down a problem <ArrowIcon />
                  </button>
                </div>
              </div>
            ))}
          {visibleMessages.map((message, index) => {
            const previousMessage = visibleMessages[index - 1];
            const retryContent =
              previousMessage?.role === "user" ? previousMessage.content : undefined;
            return (
              <article
                key={message.id}
                className={`message-row ${message.role === "user" ? "message-user" : "message-assistant"}`}
              >
                {message.role === "assistant" && (
                  <div className="message-avatar">
                    <Bot size={15} />
                  </div>
                )}
                <div className="message-body">
                  <div className="message-meta">
                    <strong>{message.role === "assistant" ? "JARVIS" : "You"}</strong>
                    <time>
                      {new Date(message.createdAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </time>
                  </div>
                  <div
                    className={`message-content ${message.role === "assistant" ? "message-markdown" : "message-plain"}`}
                  >
                    {message.content ? (
                      message.role === "assistant" ? (
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
                      ) : (
                        message.content
                      )
                    ) : message.status === "streaming" ? (
                      <span className="typing-indicator">
                        <i />
                        <i />
                        <i />
                      </span>
                    ) : null}
                  </div>
                  {message.role === "assistant" && message.status === "interrupted" && (
                    <div className="message-interrupted" role="status">
                      <span>This response was interrupted.</span>
                      {retryContent && (
                        <button
                          type="button"
                          onClick={() => void sendMessage(undefined, retryContent)}
                        >
                          Retry
                        </button>
                      )}
                    </div>
                  )}
                  {message.role === "assistant" &&
                    message.content &&
                    message.status !== "streaming" && (
                      <div className="message-tools">
                        <button onClick={() => void copyMessage(message)}>
                          {copiedId === message.id ? <Check size={13} /> : <Copy size={13} />}
                          {copiedId === message.id ? "Copied" : "Copy"}
                        </button>
                        {voiceMode && (
                          <button onClick={() => speak(message.content)}>
                            <AudioLines size={13} /> Speak
                          </button>
                        )}
                      </div>
                    )}
                </div>
              </article>
            );
          })}
        </div>
        {error && (
          <div className="chat-error" role="alert">
            <span>{error}</span>
            <button onClick={() => setError("")} aria-label="Dismiss error">
              Ã—
            </button>
          </div>
        )}
        <form className="composer-wrap" onSubmit={(event) => void sendMessage(event)}>
          <div className="composer">
            <textarea
              ref={composerRef}
              aria-label="Message JARVIS"
              rows={1}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void sendMessage();
                }
              }}
              placeholder={listening ? "Listeningâ€¦ say something" : "Message JARVISâ€¦"}
            />
            <div className="composer-controls">
              {Recognition &&
                (!voiceMode || messages.length > 0 || Boolean(messagesQuery.data?.length)) && (
                  <button
                    type="button"
                    className={`composer-icon ${listening ? "composer-listening" : ""}`}
                    onClick={toggleRecognition}
                    disabled={sending}
                    aria-label={listening ? "Stop listening" : "Start voice input"}
                    aria-pressed={listening}
                  >
                    {listening ? <MicOff size={17} /> : <Mic size={17} />}
                  </button>
                )}
              {speaking && (
                <button
                  type="button"
                  className="composer-icon"
                  aria-label="Stop speaking"
                  onClick={() => {
                    speechSequenceRef.current += 1;
                    cancelSpeech(window.speechSynthesis);
                    setSpeaking(false);
                  }}
                >
                  <StopCircle size={17} />
                </button>
              )}
              {voiceMode && (speaking || listening) && (
                <span
                  className={`voice-speaking-status ${listening ? "voice-listening-status" : ""}`}
                  role="status"
                >
                  {listening ? "Listening — transcript sends when you finish" : "Speaking response"}
                </span>
              )}
              <span className="composer-hint">Enter to send Â· Shift + Enter for new line</span>
              {sending ? (
                <button
                  type="button"
                  className="send-button send-stop"
                  aria-label="Stop response"
                  onClick={() => abortRef.current?.abort()}
                >
                  <Square size={14} fill="currentColor" />
                </button>
              ) : (
                <button
                  type="submit"
                  className="send-button"
                  disabled={!draft.trim()}
                  aria-label="Send message"
                >
                  <Send size={15} />
                </button>
              )}
            </div>
          </div>
          <p className="composer-disclaimer">
            JARVIS can make mistakes. Verify important information.
          </p>
        </form>
      </section>
      {shareConversationId && (
        <div
          className="share-dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setShareConversationId(null);
          }}
        >
          <section
            className="conversation-share-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="share-dialog-title"
          >
            <header>
              <div>
                <span className="eyebrow">PRIVATE SHARING</span>
                <h2 id="share-dialog-title">Share conversation</h2>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close sharing dialog"
                onClick={() => setShareConversationId(null)}
              >
                <X size={17} />
              </button>
            </header>
            <p className="share-dialog-description">
              Only approved email addresses signed in with their verified Google account can open
              this conversation.
            </p>
            {shareQuery.isLoading ? (
              <p className="conversation-hint">Loading approved access…</p>
            ) : shareQuery.isError ? (
              <div className="inline-error" role="alert">
                Access settings could not be loaded.
                <button
                  type="button"
                  className="text-link"
                  onClick={() => void shareQuery.refetch()}
                >
                  Retry
                </button>
              </div>
            ) : (
              <>
                <ul className="share-email-list">
                  {approvedShareEmails.map((email) => (
                    <li key={email}>
                      <span>{email}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${email} from approved access`}
                        onClick={() =>
                          setEditedShareEmails(
                            approvedShareEmails.filter((approvedEmail) => approvedEmail !== email),
                          )
                        }
                      >
                        <X size={14} />
                      </button>
                    </li>
                  ))}
                  {!approvedShareEmails.length && (
                    <li className="share-email-empty">No email addresses have access yet.</li>
                  )}
                </ul>
                <form className="share-email-form" onSubmit={updateApprovedEmails}>
                  <label htmlFor="share-email">Approve an email address</label>
                  <div>
                    <input
                      id="share-email"
                      type="email"
                      autoComplete="email"
                      maxLength={254}
                      value={shareEmailInput}
                      onChange={(event) => setShareEmailInput(event.target.value)}
                      placeholder="name@example.com"
                      required
                    />
                    <button className="secondary-button" type="submit">
                      Add email
                    </button>
                  </div>
                </form>
                {shareNotice && (
                  <p className="share-dialog-notice" role="status">
                    {shareNotice}
                  </p>
                )}
                <div className="share-dialog-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={
                      !shareEmailsChanged ||
                      saveShareEmails.isPending ||
                      revokeShareAccess.isPending
                    }
                    onClick={() =>
                      saveShareEmails.mutate({
                        id: shareConversationId,
                        emails: approvedShareEmails,
                      })
                    }
                  >
                    {saveShareEmails.isPending ? "Saving…" : "Save access"}
                  </button>
                  <button
                    type="button"
                    className="primary-button"
                    disabled={
                      !shareQuery.data?.emails.length ||
                      shareEmailsChanged ||
                      shareQuery.isLoading ||
                      shareQuery.isError
                    }
                    onClick={() => void shareConversationLink()}
                  >
                    <Share2 size={15} /> Share link
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={
                      !shareQuery.data?.emails.length ||
                      shareEmailsChanged ||
                      shareQuery.isLoading ||
                      shareQuery.isError
                    }
                    onClick={() =>
                      void copyConversationLink(shareConversationId, shareQuery.data?.emails)
                    }
                  >
                    <Link2 size={15} /> Copy link
                  </button>
                  {shareQuery.data?.emails.length ? (
                    <button
                      type="button"
                      className="share-revoke-button"
                      disabled={revokeShareAccess.isPending || saveShareEmails.isPending}
                      onClick={() => revokeShareAccess.mutate(shareConversationId)}
                    >
                      Revoke all access
                    </button>
                  ) : null}
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function ArrowIcon() {
  return <span aria-hidden="true">â†—</span>;
}
