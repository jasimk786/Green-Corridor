import React, { useState, useEffect, useRef } from 'react';
import {
  Bot,
  Sparkles,
  Send,
  RefreshCw,
  AlertTriangle,
  ShieldCheck,
  X,
  FileText,
  Activity,
  Loader2,
  Trash2,
  HelpCircle,
  ExternalLink,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { aiService, AiChatResponse, AiStatusResponse } from '@/services/aiService';
import { useAuth } from '@/contexts/AuthContext';

export interface ChatMessage {
  id: string;
  sender: 'user' | 'gemini';
  text: string;
  source?: 'GEMINI_AI' | 'SYSTEM_TELEMETRY';
  timestamp: string;
}

const DEFAULT_PROMPTS = [
  'What is the current status of active ambulances?',
  'Show signal and hardware status of monitored junctions',
  'Are there any route deviations or corridor misuse alerts?',
  'Generate today’s emergency operations performance report',
  'Which hospital destinations are currently receiving emergency patients?',
];

export const TmcAiAssistant: React.FC<{
  isOpen: boolean;
  onClose: () => void;
}> = ({ isOpen, onClose }) => {
  const { user } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: 'welcome',
      sender: 'gemini',
      text: 'Hello Operator. I am the **Green Corridor Gemini AI Intelligence Advisor**. I monitor real-time ambulance telemetry, TomTom traffic conditions, and signal preemption health across Mysuru. How can I assist you?',
      source: 'GEMINI_AI',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);
  const [inputQuery, setInputQuery] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [aiStatus, setAiStatus] = useState<AiStatusResponse | null>(null);
  const [suggestedQuestions, setSuggestedQuestions] = useState<string[]>(DEFAULT_PROMPTS);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Load backend AI status on mount
  useEffect(() => {
    let mounted = true;
    aiService
      .getStatus()
      .then((status) => {
        if (mounted) setAiStatus(status);
      })
      .catch((err) => console.warn('Could not fetch AI status:', err));
    return () => {
      mounted = false;
    };
  }, []);

  // Auto-scroll chat to bottom
  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

  const handleSendMessage = async (textToSend?: string) => {
    const query = (textToSend || inputQuery).trim();
    if (!query || isLoading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      sender: 'user',
      text: query,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputQuery('');
    setIsLoading(true);

    try {
      const role = user?.role || 'tmc';
      const data: AiChatResponse = await aiService.askAi(query, role);

      const aiMsg: ChatMessage = {
        id: `ai-${Date.now()}`,
        sender: 'gemini',
        text: data.answer,
        source: data.source,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setMessages((prev) => [...prev, aiMsg]);
      if (data.suggested_questions && data.suggested_questions.length > 0) {
        setSuggestedQuestions(data.suggested_questions);
      }
    } catch (err: any) {
      const errorMsg: ChatMessage = {
        id: `err-${Date.now()}`,
        sender: 'gemini',
        text: `⚠️ **Unable to complete request.** ${err?.response?.data?.detail || err.message || 'Please check backend network connectivity.'}`,
        source: 'SYSTEM_TELEMETRY',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleClearChat = () => {
    setMessages([
      {
        id: 'reset',
        sender: 'gemini',
        text: 'Chat history cleared. How can I assist you with Green Corridor operations?',
        source: 'GEMINI_AI',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-y-0 right-0 z-50 w-full sm:w-[460px] md:w-[500px] bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col animate-in slide-in-from-right duration-300">
      {/* Header */}
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-blue-600 via-indigo-600 to-indigo-700 text-white flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-white/20 backdrop-blur-md flex items-center justify-center shadow-inner">
            <Sparkles className="h-5 w-5 text-amber-300 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h3 className="font-bold text-sm tracking-tight">Gemini AI Intelligence</h3>
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-white/30 text-white bg-white/10 font-mono">
                {aiStatus?.model || 'Gemini 3.5'}
              </Badge>
            </div>
            <p className="text-[11px] text-blue-100 flex items-center gap-1">
              <ShieldCheck className="h-3 w-3 text-emerald-300" />
              Strict Read-Only Advisory Assistant
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            onClick={handleClearChat}
            className="h-8 w-8 text-white hover:bg-white/20 rounded-lg"
            title="Clear Chat History"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            className="h-8 w-8 text-white hover:bg-white/20 rounded-lg"
          >
            <X className="h-5 w-5" />
          </Button>
        </div>
      </div>

      {/* Safety Governance Disclaimer */}
      <div className="px-3.5 py-2 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800/50 flex items-center gap-2 text-[11px] text-amber-800 dark:text-amber-300">
        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <span>
          <strong>Safety Isolation:</strong> Physical signal preemption is managed by ESP32/LoRa hardware. AI guidance is advisory.
        </span>
      </div>

      {/* Message History */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3.5 bg-slate-50/50 dark:bg-slate-950/40">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex flex-col ${m.sender === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div className="flex items-center gap-1.5 mb-1 px-1">
              <span className="text-[10px] font-semibold text-slate-500 uppercase">
                {m.sender === 'user' ? 'Operator' : 'Gemini Advisor'}
              </span>
              <span className="text-[10px] text-slate-400">• {m.timestamp}</span>
              {m.source && (
                <span
                  className={`text-[9px] px-1.5 py-0.2 rounded font-mono font-medium ${
                    m.source === 'GEMINI_AI'
                      ? 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                      : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                  }`}
                >
                  {m.source === 'GEMINI_AI' ? '⚡ Gemini Live' : '📡 Live Telemetry'}
                </span>
              )}
            </div>

            <div
              className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-[13px] leading-relaxed shadow-sm whitespace-pre-wrap ${
                m.sender === 'user'
                  ? 'bg-blue-600 text-white rounded-tr-none'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 rounded-tl-none font-sans'
              }`}
            >
              {m.text}
            </div>
          </div>
        ))}

        {isLoading && (
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 p-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 w-fit">
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
            <span>Analyzing real-time telemetry and querying Gemini...</span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Suggested Quick Question Chips */}
      <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1.5">
        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 px-1">
          <span className="flex items-center gap-1">
            <HelpCircle className="h-3 w-3 text-blue-500" />
            Quick Operational Queries
          </span>
        </div>
        <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {suggestedQuestions.slice(0, 4).map((q, idx) => (
            <button
              key={idx}
              type="button"
              disabled={isLoading}
              onClick={() => void handleSendMessage(q)}
              className="shrink-0 text-[11px] bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950 text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 px-2.5 py-1 rounded-full border border-slate-200 dark:border-slate-700 transition-colors"
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      {/* Input Form */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2">
        <Input
          type="text"
          placeholder="Ask about active ambulances, junction status, delays..."
          value={inputQuery}
          onChange={(e) => setInputQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void handleSendMessage();
            }
          }}
          disabled={isLoading}
          className="text-xs h-9 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 focus-visible:ring-blue-500"
        />
        <Button
          onClick={() => void handleSendMessage()}
          disabled={isLoading || !inputQuery.trim()}
          size="sm"
          className="h-9 px-3 bg-blue-600 hover:bg-blue-700 text-white shrink-0 font-semibold text-xs shadow-sm"
        >
          {isLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
        </Button>
      </div>
    </div>
  );
};

