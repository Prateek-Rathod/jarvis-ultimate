import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowLeft, Bot, LoaderCircle } from "lucide-react";
import { apiRequest } from "../../lib/api";
import type { Message } from "../../types";

interface SharedConversation {
  id: string;
  title: string;
  messages: Message[];
}

export function SharedConversationPage() {
  const { id } = useParams();
  const conversationQuery = useQuery({
    queryKey: ["shared-conversation", id],
    enabled: Boolean(id),
    queryFn: () => apiRequest<SharedConversation>(`/api/v1/conversations/shared/${id}`),
  });

  return (
    <main className="shared-conversation-page">
      <header className="shared-conversation-header">
        <Link to="/voice" className="shared-conversation-back">
          <ArrowLeft size={16} /> Voice workspace
        </Link>
        <span className="eyebrow">JARVIS · SHARED CONVERSATION</span>
      </header>
      <section className="shared-conversation-content">
        {conversationQuery.isLoading ? (
          <div className="shared-conversation-state" role="status">
            <LoaderCircle size={18} /> Loading shared conversation…
          </div>
        ) : conversationQuery.isError ? (
          <div className="shared-conversation-state" role="alert">
            This conversation is unavailable to your signed-in email.
          </div>
        ) : conversationQuery.data ? (
          <>
            <h1>{conversationQuery.data.title}</h1>
            <p className="shared-conversation-notice">
              Read-only shared conversation. Access is limited to email addresses approved by its
              owner.
            </p>
            <div className="shared-message-list">
              {conversationQuery.data.messages.map((message) => (
                <article
                  className={`shared-message shared-message-${message.role}`}
                  key={message.id}
                >
                  {message.role === "assistant" && (
                    <span className="shared-message-avatar" aria-hidden="true">
                      <Bot size={16} />
                    </span>
                  )}
                  <div className="shared-message-body">
                    <div className="shared-message-meta">
                      <strong>{message.role === "assistant" ? "JARVIS" : "You"}</strong>
                      <time dateTime={message.createdAt}>
                        {new Date(message.createdAt).toLocaleString()}
                      </time>
                    </div>
                    <div className="shared-message-content">
                      {message.role === "assistant" ? (
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
                      ) : (
                        message.content
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </>
        ) : null}
      </section>
    </main>
  );
}
