import React, { useState, useEffect, useRef } from 'react';
import { vfs, chatManager, ai } from './lib/core';
import { marked } from 'marked';
import hljs from 'highlight.js';
import 'highlight.js/styles/atom-one-dark.css';
import { createIcons, icons } from 'lucide';
import * as LucideIcons from 'lucide-react';

// Setup marked globally
const renderer = new marked.Renderer();
renderer.code = (codeOrObj: any, lang?: string) => {
    const code = typeof codeOrObj === 'object' ? codeOrObj.text : codeOrObj;
    const language = typeof codeOrObj === 'object' ? codeOrObj.lang : lang;
    const validLang = language && hljs.getLanguage(language) ? language : 'text';
    const highlighted = hljs.highlightAuto(code, [validLang]).value;
    return `<div class="code-block-wrapper"><div class="code-block-header"><span class="code-block-lang">${validLang}</span><button class="code-block-btn haptic-btn" data-action="copy-code"><i data-lucide="copy" class="w-3 h-3"></i></button></div><pre><code class="hljs ${validLang}">${highlighted}</code></pre></div>`;
};
marked.use({ renderer, breaks: true, gfm: true });

export default function App() {
    const [currentView, setCurrentView] = useState('chat');
    const [autoAgentEnabled, setAutoAgentEnabled] = useState(true);
    const [isThinking, setIsThinking] = useState(false);
    const [streamingMessage, setStreamingMessage] = useState('');
    const [currentFolderPath, setCurrentFolderPath] = useState('');
    const [vfsUpdateTrigger, setVfsUpdateTrigger] = useState(0);
    const [chatUpdateTrigger, setChatUpdateTrigger] = useState(0);
    const [isModelDropdownOpen, setIsModelDropdownOpen] = useState(false);
    const [modelSearch, setModelSearch] = useState('');
    const [toasts, setToasts] = useState<any[]>([]);
    const [modals, setModals] = useState({ vfsPicker: false, editor: false, preview: false });
    const [editorFile, setEditorFile] = useState({ path: '', content: '' });
    const [previewContent, setPreviewContent] = useState('');
    const [chatInput, setChatInput] = useState('');
    const [keys, setKeys] = useState({ groq: '', gemini: '', nvidia: '', mistral: '' });
    const [isSidebarOpen, setIsSidebarOpen] = useState(false);
    const [isInputFocused, setIsInputFocused] = useState(false);

    const chatEndRef = useRef<HTMLDivElement>(null);
    const chatInputRef = useRef<HTMLTextAreaElement>(null);

    const toast = (msg: string, type = 'success') => {
        const id = Date.now();
        setToasts(prev => [...prev, { id, msg, type }]);
        setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 3000);
    };

    const formatTime = (ts: number) => new Date(ts).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });

    useEffect(() => {
        setKeys({
            groq: ai.getKey('groq'),
            gemini: ai.getKey('gemini'),
            nvidia: ai.getKey('nvidia'),
            mistral: ai.getKey('mistral')
        });
    }, []);

    useEffect(() => {
        chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [chatUpdateTrigger, streamingMessage, currentView]);

    useEffect(() => {
        createIcons({ icons });
    }, [chatUpdateTrigger, streamingMessage, currentView, vfsUpdateTrigger, modals]);

    useEffect(() => {
        const handleGlobalClick = (e: MouseEvent) => {
            const target = e.target as HTMLElement;
            
            const copyCodeBtn = target.closest('[data-action="copy-code"]');
            if (copyCodeBtn) {
                const code = copyCodeBtn.closest('.code-block-wrapper')?.querySelector('code')?.innerText;
                if (code) navigator.clipboard.writeText(code).then(() => toast('Kód zkopírován!'));
                return;
            }

            const copyMsgBtn = target.closest('[data-action="copy-msg"]');
            if (copyMsgBtn) {
                const text = copyMsgBtn.closest('.chat-message')?.querySelector('.markdown-content')?.textContent;
                if (text) navigator.clipboard.writeText(text).then(() => toast('Zpráva zkopírována'));
                return;
            }

            const speakMsgBtn = target.closest('[data-action="speak-msg"]');
            if (speakMsgBtn) {
                if (window.speechSynthesis.speaking) {
                    window.speechSynthesis.cancel();
                    return;
                }
                const text = speakMsgBtn.closest('.chat-message')?.querySelector('.markdown-content')?.textContent;
                if (text) {
                    const u = new SpeechSynthesisUtterance(text);
                    u.lang = 'cs-CZ';
                    window.speechSynthesis.speak(u);
                    toast('Přehrávání hlasu...', 'success');
                }
                return;
            }
        };

        document.addEventListener('click', handleGlobalClick);
        return () => document.removeEventListener('click', handleGlobalClick);
    }, []);

    const processAgentActions = (text: string) => {
        const writeRegex = /<file_action\s+type="write"\s+path="([^"]+)">([\s\S]*?)<\/file_action>/gi;
        const simpleRegex = /<file_action\s+type="(delete|mkdir)"\s+path="([^"]+)"\s*\/>/gi;
        
        let actions = []; let m;
        while((m = writeRegex.exec(text)) !== null) {
            let content = m[2].trim();
            if(content.startsWith('```')) content = content.replace(/^```[a-z]*\n/, '').replace(/\n```$/, '');
            actions.push({type: 'write', path: m[1], content});
        }
        while((m = simpleRegex.exec(text)) !== null) actions.push({type: m[1], path: m[2]});

        if(!actions.length) return null;

        let logHtml = '';
        for(const act of actions) {
            try {
                if(act.type === 'write') {
                    const r = vfs.write(act.path, act.content);
                    if(r.error) throw new Error(r.error);
                    logHtml += `<div class="ai-action-badge success"><i data-lucide="check-circle" class="w-3.5 h-3.5"></i> Zápis VFS: ${act.path}</div> `;
                }
                if(act.type === 'mkdir') {
                    const r = vfs.mkdir(act.path);
                    if(r.error) throw new Error(r.error);
                    logHtml += `<div class="ai-action-badge success"><i data-lucide="folder-plus" class="w-3.5 h-3.5"></i> Složka: ${act.path}</div> `;
                }
                if(act.type === 'delete') {
                    const r = vfs.delete(act.path);
                    if(r.error) throw new Error(r.error);
                    logHtml += `<div class="ai-action-badge"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i> Smazáno: ${act.path}</div> `;
                }
            } catch(e: any) {
                logHtml += `<div class="ai-action-badge error"><i data-lucide="shield-alert" class="w-3.5 h-3.5"></i> Selhání (${act.path}): ${e.message}</div> `;
            }
        }
        setVfsUpdateTrigger(prev => prev + 1);
        return logHtml;
    };

    const handleSendMessage = async () => {
        if (isThinking) return;
        const text = chatInput.trim();
        if (!text) return;

        setChatInput('');
        if (chatInputRef.current) chatInputRef.current.style.height = 'auto';
        
        chatManager.addMessage('user', text);
        setChatUpdateTrigger(prev => prev + 1);
        setIsThinking(true);

        const startTime = performance.now();

        try {
            const systemPrompt = `Jsi integrovaná AI v NeuralHub OS v4.5. Jsi expertní vývojář. Odpovídej čistě a v češtině.
Struktura VFS:
${vfs.generateTreeString()}

Pro vytvoření/aktualizaci souboru (POUŽIJ XML!):
<file_action type="write" path="src/app.js">
console.log("ahoj");
</file_action>
Pro smazání: <file_action type="delete" path="src/app.js" />
Pro složku: <file_action type="mkdir" path="nova_slozka" />`;
            
            let fullResponse = '';
            await ai.send(chatManager.getCurrent().messages, systemPrompt, (chunk, accumulated) => {
                fullResponse = accumulated;
                let disp = accumulated.replace(/<file_action[\s\S]*?(<\/file_action>|\/>)/g, '*Zpracovávám datová pole VFS...*');
                setStreamingMessage(disp);
            });

            const endTime = performance.now();
            const durationSec = ((endTime - startTime) / 1000).toFixed(2);
            const estimatedTokens = Math.ceil((fullResponse.length + systemPrompt.length + text.length) / 3.5);
            const speed = (estimatedTokens / durationSec).toFixed(0);

            let finalDisplay = fullResponse;
            if (autoAgentEnabled) {
                const actionLogs = processAgentActions(fullResponse);
                if (actionLogs) finalDisplay = fullResponse.replace(/<file_action[\s\S]*?(<\/file_action>|\/>)/g, '') + `\n\n${actionLogs}`;
                else finalDisplay = fullResponse.replace(/<file_action[\s\S]*?(<\/file_action>|\/>)/g, '');
            } else {
                finalDisplay = fullResponse.replace(/<file_action[\s\S]*?(<\/file_action>|\/>)/g, '\n*(Operace se soubory zablokovány - AutoAgent je vypnutý)*');
            }

            const meta = { duration: durationSec, tokens: estimatedTokens, speed, model: ai.getCurrentModelName() };
            
            chatManager.addMessage('assistant', finalDisplay, meta);
            setStreamingMessage('');
            setChatUpdateTrigger(prev => prev + 1);

            const curChat = chatManager.getCurrent();
            if (curChat.messages.length === 2 && curChat.title === 'Nová relace') {
                ai.generateChatTitle(text).then(title => {
                    if (title) {
                        chatManager.rename(curChat.id, title);
                        setChatUpdateTrigger(prev => prev + 1);
                    }
                });
            }

        } catch (e: any) {
            let errorMsg = e.message || 'Neznámá chyba';
            if (errorMsg.toLowerCase().includes('api key') || errorMsg.toLowerCase().includes('unauthorized') || errorMsg.includes('401')) errorMsg = 'Neplatný API klíč. Zkontrolujte nastavení klíčů.';
            else if (errorMsg.toLowerCase().includes('quota') || errorMsg.includes('429')) errorMsg = 'Překročen limit požadavků API (Quota).';
            else if (errorMsg.toLowerCase().includes('max tokens') || errorMsg.toLowerCase().includes('exceeded')) errorMsg = 'Odpověď byla příliš dlouhá a byla přerušena.';
            else if (errorMsg.toLowerCase().includes('fetch failed') || errorMsg.toLowerCase().includes('network')) errorMsg = 'Chyba sítě. Zkontrolujte připojení k internetu.';
            else if (errorMsg.length > 100) errorMsg = 'Server vrátil neznámou chybu. Zkontrolujte API klíč a připojení.';
            
            toast(`Chyba AI: ${errorMsg}`, 'error');
            setStreamingMessage('');
        } finally {
            setIsThinking(false);
        }
    };

    const handleSaveKey = (provider: string, key: string) => {
        ai.setKey(provider, key);
        toast(`Klíč ${provider.toUpperCase()} uložen.`);
    };

    const handleRunCode = () => {
        const ext = editorFile.path.split('.').pop()?.toLowerCase();
        if (ext === 'js') {
            setModals(m => ({ ...m, editor: false }));
            const origLog = console.log;
            console.log = (...args) => { origLog(...args); toast(args.map(a => typeof a === 'object' ? JSON.stringify(a) : a).join(' ')); };
            try { const fn = new Function(editorFile.content); fn(); } catch(e: any) { toast(e.message, 'error'); } finally { console.log = origLog; }
        } else if (ext === 'html') {
            setPreviewContent(editorFile.content.includes('<body') ? editorFile.content : `<html><body style="font-family:sans-serif;color:black;">${editorFile.content}</body></html>`);
            setModals(m => ({ ...m, preview: true }));
        }
    };

    const currentChat = chatManager.getCurrent();
    const currentFolderNode = currentFolderPath ? vfs.resolveNode(currentFolderPath) : vfs.root;
    const folderEntries = currentFolderNode && currentFolderNode.type === 'folder' 
        ? Object.entries(currentFolderNode.children).sort((a: any, b: any) => {
            if (a[1].type !== b[1].type) return a[1].type === 'folder' ? -1 : 1;
            return a[0].localeCompare(b[0]);
        }) : [];

    return (
        <>
            <div className="bg-orb bg-orb-1"></div>
            <div className="bg-orb bg-orb-2"></div>
            <div className="bg-orb bg-orb-3"></div>

            <header className="glass flex items-center justify-between px-4 py-3 flex-shrink-0 z-30 relative rounded-b-2xl mx-2 mt-2">
                <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-sky-500 flex items-center justify-center glow-accent shadow-lg">
                        <LucideIcons.Hexagon className="w-4 h-4 text-white" />
                    </div>
                    <div>
                        <h1 className="text-sm font-bold tracking-wide bg-clip-text text-transparent bg-gradient-to-r from-white to-gray-400">NeuralHub OS</h1>
                        <div className="text-[10px] text-gray-400 flex items-center gap-1.5 font-mono mt-0.5">
                            <span className="flex items-center gap-1"><div className="w-1.5 h-1.5 rounded-full text-emerald-400 bg-current status-pulse"></div> v4.5</span>
                            <span className="opacity-50">|</span>
                            <span className="text-sky-300">{vfs.getStats()}</span>
                        </div>
                    </div>
                </div>
                
                <div className="flex items-center gap-2 relative">
                    <button onClick={() => setAutoAgentEnabled(!autoAgentEnabled)} className={`haptic-btn px-3 py-1.5 rounded-xl text-[11px] font-semibold flex items-center gap-1.5 transition-all hidden sm:flex ${autoAgentEnabled ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shadow-[0_0_15px_rgba(16,185,129,0.15)]' : 'bg-white/5 text-gray-400 border border-white/10'}`}>
                        {autoAgentEnabled ? <><LucideIcons.Bot className="w-3.5 h-3.5" /> Agent</> : <><LucideIcons.BotOff className="w-3.5 h-3.5" /> Agent VYP</>}
                    </button>
                    <button onClick={() => setIsModelDropdownOpen(!isModelDropdownOpen)} className="haptic-btn flex items-center gap-2 px-3 py-1.5 glass-card hover:bg-white/5 transition-colors ml-1">
                        <LucideIcons.Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                        <span className="text-xs font-medium max-w-[120px] sm:max-w-[150px] truncate">{ai.getCurrentModelName()}</span>
                        <LucideIcons.ChevronDown className="w-3.5 h-3.5 text-gray-400" />
                    </button>
                    
                    <div className={`model-dropdown ${isModelDropdownOpen ? 'open' : ''}`}>
                        <div className="p-3 border-b border-white/5">
                            <input type="text" value={modelSearch} onChange={e => setModelSearch(e.target.value)} className="w-full glass-input rounded-lg px-3 py-2 text-xs outline-none" placeholder="Hledat model..." />
                        </div>
                        <div className="pb-2">
                            {Object.entries(ai.providers).map(([provKey, prov]: any) => {
                                const filteredModels = prov.models.filter((m: any) => m.name.toLowerCase().includes(modelSearch.toLowerCase()));
                                if (filteredModels.length === 0) return null;
                                return (
                                    <React.Fragment key={provKey}>
                                        <div className="provider-header">{prov.label}</div>
                                        {filteredModels.map((m: any) => {
                                            const isSel = ai.selected.model === m.id && ai.selected.provider === provKey;
                                            return (
                                                <div key={m.id} className={`model-item ${isSel ? 'active' : ''}`} onClick={() => {
                                                    ai.selectModel(provKey, m.id);
                                                    setIsModelDropdownOpen(false);
                                                    toast(`AI Systém: ${m.name}`);
                                                }}>
                                                    <span>{m.name}</span> {isSel && <LucideIcons.CheckCircle2 className="w-4 h-4" />}
                                                </div>
                                            );
                                        })}
                                    </React.Fragment>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </header>

            <main className="flex-1 overflow-hidden relative flex mt-2">
                {isSidebarOpen && (
                    <div className="fixed inset-0 bg-black/50 z-[55] md:hidden backdrop-blur-sm" onClick={() => setIsSidebarOpen(false)} />
                )}
                <aside className={`w-72 flex flex-col flex-shrink-0 glass rounded-r-3xl border-l-0 z-[60] absolute md:relative h-full transition-transform duration-300 ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'} md:flex`}>
                    <div className="p-4">
                        <button onClick={() => { chatManager.createNew(); setChatUpdateTrigger(prev => prev + 1); setIsSidebarOpen(false); }} className="haptic-btn w-full py-2.5 bg-white text-black rounded-xl text-xs font-bold flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(255,255,255,0.2)] hover:bg-gray-200">
                            <LucideIcons.Plus className="w-4 h-4" /> Nová konverzace
                        </button>
                    </div>
                    <div className="px-5 py-2 text-[10px] font-bold text-gray-500 uppercase tracking-widest flex items-center gap-2">
                        Historie
                    </div>
                    <div className="flex-1 overflow-y-auto px-3 pb-4 space-y-1 custom-scrollbar">
                        {chatManager.chats.map((c: any) => {
                            const isActive = c.id === chatManager.currentId;
                            return (
                                <div key={c.id} onClick={() => { chatManager.currentId = c.id; chatManager.save(); setChatUpdateTrigger(prev => prev + 1); setIsSidebarOpen(false); }} className={`group flex items-center justify-between px-4 py-3 rounded-2xl cursor-pointer transition-all text-[13px] mb-1 ${isActive ? 'bg-indigo-500/20 text-indigo-200 border border-indigo-500/30 glow-accent' : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'}`}>
                                    <div className="flex items-center gap-3 overflow-hidden w-full">
                                        <LucideIcons.MessageSquare className="w-4 h-4 flex-shrink-0" />
                                        <span className="truncate font-semibold flex-1">{c.title}</span>
                                    </div>
                                    <button onClick={(e) => { e.stopPropagation(); if(confirm('Smazat tuto konverzaci?')){ chatManager.delete(c.id); setChatUpdateTrigger(prev => prev + 1); } }} className="p-1.5 hover:bg-red-500/20 rounded-lg text-red-400 opacity-0 group-hover:opacity-100 transition-opacity">
                                        <LucideIcons.Trash2 className="w-4 h-4" />
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                </aside>

                <div className="flex-1 flex flex-col min-w-0 relative z-10">
                    <div className={`view-section flex-1 ${currentView === 'chat' ? 'active' : ''}`}>
                        <div className="absolute top-2 right-4 z-20 flex gap-2">
                            <button onClick={() => {
                                const c = chatManager.getCurrent();
                                if(!c || !c.messages.length) return toast('Chat je prázdný', 'warning');
                                let md = `# ${c.title}\n\n`;
                                c.messages.forEach((m: any) => { md += `### ${m.role === 'user' ? '👤 Vy' : '🧠 AI'} (${formatTime(m.ts)})\n${m.content}\n\n---\n\n`; });
                                const blob = new Blob([md], { type: 'text/markdown' });
                                const url = URL.createObjectURL(blob);
                                const a = document.createElement('a'); a.href = url; a.download = `${c.title}.md`; a.click();
                                toast('Exportováno do MD');
                            }} className="haptic-btn p-2 glass-card hover:bg-white/10 text-gray-300 transition-colors rounded-xl" title="Exportovat do Markdown">
                                <LucideIcons.Download className="w-4 h-4" />
                            </button>
                            <button onClick={() => setIsSidebarOpen(true)} className="md:hidden haptic-btn p-2 glass-card hover:bg-white/10 text-gray-300 transition-colors rounded-xl">
                                <LucideIcons.Menu className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto p-4 pt-14 md:px-16 md:py-6 md:pt-6 relative scroll-smooth custom-scrollbar">
                            {!currentChat || !currentChat.messages.length ? (
                                <div className="flex flex-col items-center justify-center h-full text-gray-500 mt-10 animate-fade-in">
                                    <div className="w-16 h-16 glass rounded-full flex items-center justify-center mb-6 border border-white/10 glow-accent"><LucideIcons.Cpu className="w-8 h-8 text-indigo-400" /></div>
                                    <h2 className="text-xl font-bold text-white mb-2 tracking-wide">NeuralHub OS <span className="text-indigo-400">v4.5</span></h2>
                                    <p className="text-sm text-center max-w-sm mt-1 leading-relaxed">Inteligentní Glass rozhraní s podporou VFS a automatickým generováním názvů.</p>
                                </div>
                            ) : (
                                currentChat.messages.map((m: any, i: number) => (
                                    <div key={i} className={`chat-message ${m.role} animate-slide-up`}>
                                        {m.role === 'assistant' ? (
                                            <>
                                                <div className="markdown-content" dangerouslySetInnerHTML={{ __html: marked.parse(m.content) }} />
                                                <div className="msg-meta">
                                                    <div className="msg-meta-item interactive" data-action="copy-msg" title="Zkopírovat zprávu"><LucideIcons.Copy className="w-3 h-3" /></div>
                                                    <div className="msg-meta-item interactive" data-action="speak-msg" title="Přečíst nahlas"><LucideIcons.Volume2 className="w-3 h-3" /></div>
                                                    {m.meta && (
                                                        <>
                                                            <div className="msg-meta-item ml-2" title="Čas generování"><LucideIcons.Clock className="w-3 h-3" /> {m.meta.duration}s</div>
                                                            <div className="msg-meta-item" title="Odhad tokenů"><LucideIcons.Hexagon className="w-3 h-3" /> ~{m.meta.tokens}</div>
                                                            <div className="msg-meta-item" title="Rychlost"><LucideIcons.Zap className="w-3 h-3" /> {m.meta.speed} tk/s</div>
                                                            <div className="msg-meta-item ml-auto !border-indigo-500/30 !bg-indigo-500/10 !text-indigo-300" title="Model"><LucideIcons.Cpu className="w-3 h-3" /> {m.meta.model}</div>
                                                        </>
                                                    )}
                                                </div>
                                            </>
                                        ) : (
                                            <>
                                                {m.content} <div className="msg-timestamp">{formatTime(m.ts)}</div>
                                            </>
                                        )}
                                    </div>
                                ))
                            )}
                            {streamingMessage && (
                                <div className="chat-message assistant animate-slide-up">
                                    <div className="markdown-content" dangerouslySetInnerHTML={{ __html: marked.parse(streamingMessage) }} />
                                </div>
                            )}
                            {isThinking && (
                                <div className="mt-4 mb-2">
                                    <div className="inline-flex gap-2 items-center px-4 py-2 glass-heavy rounded-2xl border border-indigo-500/30 glow-accent">
                                        <span className="text-[10px] text-indigo-200 font-mono uppercase tracking-wider font-semibold">Generuji</span>
                                        <div className="flex gap-1.5"><div className="typing-dot"></div><div className="typing-dot"></div><div className="typing-dot"></div></div>
                                    </div>
                                </div>
                            )}
                            <div ref={chatEndRef} />
                        </div>
                        
                        <div className="w-full px-4 md:px-16 z-30 pt-2 pb-2">
                            <div className="max-w-4xl mx-auto relative group glass-heavy rounded-2xl p-1 glow-accent flex items-end">
                                <button onClick={() => setModals(m => ({ ...m, vfsPicker: true }))} className="haptic-btn p-2.5 ml-1 mb-1 text-gray-400 hover:text-white transition-colors rounded-xl hover:bg-white/5" title="Připojit soubor z VFS">
                                    <LucideIcons.Paperclip className="w-5 h-5" />
                                </button>
                                <textarea 
                                    ref={chatInputRef}
                                    value={chatInput}
                                    onChange={e => {
                                        setChatInput(e.target.value);
                                        e.target.style.height = 'auto';
                                        e.target.style.height = Math.min(e.target.scrollHeight, 200) + 'px';
                                    }}
                                    onFocus={() => setIsInputFocused(true)}
                                    onBlur={() => setIsInputFocused(false)}
                                    onKeyDown={e => { if(e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSendMessage(); } }}
                                    rows={1} 
                                    className="flex-1 bg-transparent border-0 rounded-xl pl-2 pr-12 py-3.5 text-[14px] text-white outline-none resize-none placeholder:text-gray-500 custom-scrollbar" 
                                    placeholder="Napište zprávu..." 
                                    style={{ minHeight: '52px', maxHeight: '200px' }} 
                                />
                                <button onClick={handleSendMessage} disabled={isThinking} className="absolute right-2 bottom-2 haptic-btn w-10 h-10 bg-indigo-500 text-white rounded-xl hover:bg-indigo-400 transition-all shadow-[0_0_15px_rgba(79,70,229,0.5)] flex items-center justify-center disabled:opacity-50">
                                    <LucideIcons.ArrowUp className="w-5 h-5" />
                                </button>
                            </div>
                        </div>
                    </div>

                    <div className={`view-section flex-1 ${currentView === 'files' ? 'active' : ''}`}>
                        <div className="glass mx-4 mt-2 rounded-2xl flex flex-col flex-1 overflow-hidden">
                            <div className="flex items-center justify-between p-3 border-b border-white/5 bg-white/5">
                                <div className="flex items-center gap-2 text-[13px] overflow-x-auto no-scrollbar font-mono text-indigo-300 bg-indigo-500/10 px-3 py-1.5 rounded-lg border border-indigo-500/20">
                                    <button onClick={() => setCurrentFolderPath('')} className="hover:text-white transition-colors flex items-center gap-1"><LucideIcons.HardDrive className="w-4 h-4" /> root</button>
                                    {currentFolderPath && currentFolderPath.split('/').map((p, i, arr) => {
                                        const path = arr.slice(0, i + 1).join('/');
                                        return (
                                            <React.Fragment key={path}>
                                                <span className="opacity-50 mx-1">/</span>
                                                <button onClick={() => setCurrentFolderPath(path)} className={`hover:text-indigo-100 transition-colors ${i === arr.length - 1 ? 'text-indigo-100 font-bold' : 'opacity-80'}`}>{p}</button>
                                            </React.Fragment>
                                        );
                                    })}
                                </div>
                                <div className="flex gap-2 flex-shrink-0 ml-4">
                                    <button onClick={() => {
                                        const name = prompt('Název souboru (např. script.js):');
                                        if(name) {
                                            const path = currentFolderPath ? `${currentFolderPath}/${name}` : name;
                                            const res = vfs.write(path, '');
                                            if(res.error) toast(res.error, 'error'); 
                                            else { setVfsUpdateTrigger(prev => prev + 1); setEditorFile({ path, content: '' }); setModals(m => ({ ...m, editor: true })); }
                                        }
                                    }} className="haptic-btn px-3 py-1.5 glass-card hover:bg-white/10 rounded-xl text-white text-[12px] font-medium flex items-center gap-1.5"><LucideIcons.FilePlus className="w-3.5 h-3.5" /> Nový</button>
                                    <button onClick={() => {
                                        const name = prompt('Název složky:');
                                        if(name) {
                                            const res = vfs.mkdir(currentFolderPath ? `${currentFolderPath}/${name}` : name);
                                            if(res.error) toast(res.error, 'error'); else setVfsUpdateTrigger(prev => prev + 1);
                                        }
                                    }} className="haptic-btn px-3 py-1.5 glass-card hover:bg-white/10 rounded-xl text-white text-[12px] font-medium flex items-center gap-1.5"><LucideIcons.FolderPlus className="w-3.5 h-3.5" /> Složka</button>
                                </div>
                            </div>
                            <div className="flex-1 overflow-y-auto p-2 text-[14px] custom-scrollbar">
                                {!currentFolderNode || currentFolderNode.type !== 'folder' ? (
                                    <div className="text-center text-red-400 py-10 font-medium">Cílový adresář neexistuje</div>
                                ) : (
                                    <>
                                        {currentFolderPath && (
                                            <div className="flex items-center gap-4 p-3 rounded-2xl hover:bg-white/5 cursor-pointer transition-colors text-gray-400 font-medium mb-1" onClick={() => setCurrentFolderPath(currentFolderPath.split('/').slice(0,-1).join('/'))}>
                                                <LucideIcons.CornerLeftUp className="w-5 h-5" /><span>O úroveň výš..</span>
                                            </div>
                                        )}
                                        {folderEntries.map(([name, item]: any) => {
                                            const fullPath = currentFolderPath ? `${currentFolderPath}/${name}` : name;
                                            const isFolder = item.type === 'folder';
                                            return (
                                                <div key={name} className="group flex items-center justify-between p-3 rounded-2xl hover:bg-white/5 cursor-pointer transition-colors border border-transparent hover:border-white/10 mb-1">
                                                    <div className="flex items-center gap-4 flex-1 overflow-hidden" onClick={() => isFolder ? setCurrentFolderPath(fullPath) : (() => {
                                                        const data = vfs.read(fullPath);
                                                        if (!data.error && !data.isFolder) {
                                                            setEditorFile({ path: fullPath, content: data.content });
                                                            setModals(m => ({ ...m, editor: true }));
                                                        }
                                                    })()}>
                                                        <div className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center border border-white/5">
                                                            {isFolder ? <LucideIcons.Folder className="w-5 h-5 text-sky-400" /> : <LucideIcons.File className="w-5 h-5 text-gray-400" />}
                                                        </div>
                                                        <div className="flex flex-col">
                                                            <span className="truncate text-white font-medium">{name}</span>
                                                            <span className="text-[10px] text-gray-500">{isFolder ? 'Složka' : 'Soubor'}</span>
                                                        </div>
                                                    </div>
                                                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity pr-2">
                                                        <button className="haptic-btn p-2 hover:bg-red-500/20 text-red-400 rounded-xl transition-colors" onClick={() => { vfs.delete(fullPath); setVfsUpdateTrigger(prev => prev + 1); }}>
                                                            <LucideIcons.Trash2 className="w-4 h-4" />
                                                        </button>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className={`view-section flex-1 ${currentView === 'settings' ? 'active' : ''}`}>
                        <div className="flex-1 overflow-y-auto p-4 md:p-8 custom-scrollbar">
                            <div className="max-w-2xl mx-auto space-y-6">
                                <div className="glass rounded-3xl p-6 relative overflow-hidden">
                                    <div className="absolute top-0 right-0 w-32 h-32 bg-indigo-500/20 rounded-full filter blur-3xl"></div>
                                    <h2 className="text-sm font-bold uppercase tracking-widest text-indigo-400 mb-5 flex items-center gap-2"><LucideIcons.Key className="w-4 h-4" /> API Přístupy</h2>
                                    <div className="space-y-4 relative z-10">
                                        {['groq', 'gemini', 'nvidia', 'mistral'].map(provider => (
                                            <div key={provider} className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
                                                <label className="w-24 text-xs font-semibold text-gray-400 uppercase tracking-wider">{provider}</label>
                                                <input type="password" value={(keys as any)[provider]} onChange={e => setKeys({ ...keys, [provider]: e.target.value })} className="flex-1 glass-input rounded-xl px-4 py-2.5 text-sm" placeholder="..." />
                                                <button onClick={() => handleSaveKey(provider, (keys as any)[provider])} className="haptic-btn px-4 py-2.5 bg-white/10 border border-white/20 rounded-xl text-xs font-bold hover:bg-white/20">Uložit</button>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                <div className="glass rounded-3xl p-6 relative overflow-hidden">
                                    <div className="absolute bottom-0 left-0 w-32 h-32 bg-red-500/10 rounded-full filter blur-3xl"></div>
                                    <h2 className="text-sm font-bold uppercase tracking-widest text-red-400 mb-5 flex items-center gap-2"><LucideIcons.ShieldAlert className="w-4 h-4" /> Systém a Data</h2>
                                    <div className="space-y-3 relative z-10">
                                        <button onClick={() => { if(confirm('Opravdu vymazat celý VFS? Přijdete o veškerý kód.')) { vfs.reset(); setCurrentFolderPath(''); setVfsUpdateTrigger(prev => prev + 1); toast('Systém VFS byl formátován'); } }} className="w-full haptic-btn flex justify-between items-center px-5 py-3.5 bg-red-500/5 hover:bg-red-500/10 rounded-xl border border-red-500/20 transition-colors text-sm font-medium text-red-200">
                                            <span>Formátovat virtuální disk (VFS)</span>
                                            <LucideIcons.HardDrive className="w-4 h-4 text-red-400" />
                                        </button>
                                        <button onClick={() => { if(confirm('Opravdu smazat všechny chaty?')) { chatManager.clearAll(); setChatUpdateTrigger(prev => prev + 1); toast('Paměť AI vymazána'); } }} className="w-full haptic-btn flex justify-between items-center px-5 py-3.5 bg-red-500/5 hover:bg-red-500/10 rounded-xl border border-red-500/20 transition-colors text-sm font-medium text-red-200">
                                            <span>Vymazat historii chatů</span>
                                            <LucideIcons.MessageSquareX className="w-4 h-4 text-red-400" />
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                    
                    <div className={`p-4 flex justify-center flex-shrink-0 transition-all duration-200 ${isInputFocused ? 'hidden' : ''}`}>
                        <nav className="glass-heavy shadow-[0_20px_40px_rgba(0,0,0,0.5)] w-full max-w-[400px] rounded-2xl p-2">
                            <div className="flex justify-between items-center px-2">
                                <button onClick={() => setCurrentView('chat')} className={`flex-1 flex flex-col items-center py-2.5 gap-1.5 rounded-xl transition-all ${currentView === 'chat' ? 'text-white bg-white/5' : 'text-gray-400 hover:text-white hover:bg-white/5'}`}>
                                    <LucideIcons.MessagesSquare className="w-5 h-5" />
                                    <span className="text-[10px] font-bold uppercase tracking-wider">Chat</span>
                                </button>
                                <button onClick={() => setCurrentView('files')} className={`flex-1 flex flex-col items-center py-2.5 gap-1.5 rounded-xl transition-all ${currentView === 'files' ? 'text-white bg-white/5' : 'text-gray-400 hover:text-white hover:bg-white/5'}`}>
                                    <LucideIcons.FolderOpen className="w-5 h-5" />
                                    <span className="text-[10px] font-bold uppercase tracking-wider">Soubory</span>
                                </button>
                                <button onClick={() => setCurrentView('settings')} className={`flex-1 flex flex-col items-center py-2.5 gap-1.5 rounded-xl transition-all ${currentView === 'settings' ? 'text-white bg-white/5' : 'text-gray-400 hover:text-white hover:bg-white/5'}`}>
                                    <LucideIcons.Settings2 className="w-5 h-5" />
                                    <span className="text-[10px] font-bold uppercase tracking-wider">Nastavení</span>
                                </button>
                            </div>
                        </nav>
                    </div>
                </div>
            </main>

            <div className={`modal-backdrop ${modals.vfsPicker ? 'open' : ''}`} onClick={(e) => e.target === e.currentTarget && setModals(m => ({ ...m, vfsPicker: false }))}>
                <div className="modal-content !max-w-2xl h-[70vh]">
                    <div className="flex items-center justify-between p-3 border-b border-white/10 bg-white/5">
                        <div className="flex items-center gap-2 font-bold text-[13px] pl-2 text-indigo-300">
                            <LucideIcons.Paperclip className="w-4 h-4" /> Vyberte soubor pro vložení do kontextu
                        </div>
                        <button onClick={() => setModals(m => ({ ...m, vfsPicker: false }))} className="haptic-btn p-1.5 hover:bg-white/10 rounded-lg text-gray-400"><LucideIcons.X className="w-5 h-5" /></button>
                    </div>
                    <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
                        {vfs.getAllFiles().length === 0 ? (
                            <div className="text-center text-gray-500 mt-10">VFS je prázdný</div>
                        ) : (
                            vfs.getAllFiles().map((f: any) => (
                                <div key={f.path} onClick={() => {
                                    const appendTxt = `\n\n[Soubor: ${f.path}]\n\`\`\`\n${f.content}\n\`\`\`\n`;
                                    setChatInput(prev => prev + appendTxt);
                                    setModals(m => ({ ...m, vfsPicker: false }));
                                    toast(`Přiložen soubor: ${f.name}`);
                                }} className="flex items-center gap-3 p-3 glass-card hover:bg-white/10 cursor-pointer transition-colors mb-2">
                                    <LucideIcons.FileCode className="w-5 h-5 text-sky-400" />
                                    <span className="text-white text-sm font-medium">{f.path}</span>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            </div>

            <div className={`modal-backdrop ${modals.editor ? 'open' : ''}`} onClick={(e) => e.target === e.currentTarget && setModals(m => ({ ...m, editor: false }))}>
                <div className="modal-content !max-w-5xl h-[88vh]">
                    <div className="flex items-center justify-between p-3 border-b border-white/10 bg-white/5">
                        <div className="flex items-center gap-2 font-mono text-[13px] pl-2">
                            <LucideIcons.Code2 className="w-4 h-4 text-sky-400" />
                            <span className="text-white font-semibold tracking-wide">{editorFile.path.split('/').pop()}</span>
                        </div>
                        <div className="flex gap-2">
                            {['js', 'html'].includes(editorFile.path.split('.').pop()?.toLowerCase() || '') && (
                                <button onClick={handleRunCode} className="haptic-btn px-4 py-1.5 bg-sky-500 text-white rounded-lg text-[12px] font-bold transition-colors flex items-center gap-1.5 shadow-[0_0_15px_rgba(14,165,233,0.4)]">
                                    <LucideIcons.Play className="w-3.5 h-3.5 fill-current" /> Spustit
                                </button>
                            )}
                            <button onClick={() => { vfs.write(editorFile.path, editorFile.content); toast('Soubor bezpečně uložen.'); }} className="haptic-btn px-4 py-1.5 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg text-[12px] font-bold transition-colors text-white">Uložit</button>
                            <button onClick={() => setModals(m => ({ ...m, editor: false }))} className="haptic-btn p-1.5 hover:bg-white/10 rounded-lg text-gray-400"><LucideIcons.X className="w-5 h-5" /></button>
                        </div>
                    </div>
                    <div className="flex-1 flex flex-col min-h-0 relative bg-black/40">
                        <textarea value={editorFile.content} onChange={e => setEditorFile({ ...editorFile, content: e.target.value })} className="absolute inset-0 w-full h-full bg-transparent border-0 resize-none font-mono text-[14px] leading-relaxed text-gray-200 outline-none p-5 custom-scrollbar" spellCheck="false" />
                    </div>
                </div>
            </div>

            <div className={`modal-backdrop ${modals.preview ? 'open' : ''}`} onClick={(e) => e.target === e.currentTarget && setModals(m => ({ ...m, preview: false }))}>
                <div className="modal-content !max-w-5xl h-[90vh]">
                    <div className="flex items-center justify-between p-3 border-b border-white/10 bg-white/5">
                        <div className="flex items-center gap-2 text-[14px] font-bold pl-2 text-sky-400"><LucideIcons.LayoutTemplate className="w-5 h-5" /> Live Preview</div>
                        <button onClick={() => setModals(m => ({ ...m, preview: false }))} className="haptic-btn p-1.5 hover:bg-white/10 rounded-lg text-gray-400"><LucideIcons.X className="w-5 h-5" /></button>
                    </div>
                    <div className="flex-1 min-h-0 bg-white overflow-hidden relative rounded-b-3xl">
                        <iframe srcDoc={previewContent} className="w-full h-full border-0 bg-white" sandbox="allow-scripts allow-modals allow-forms" />
                    </div>
                </div>
            </div>

            <div className="fixed top-6 right-1/2 translate-x-1/2 md:translate-x-0 md:right-6 z-[200] flex flex-col gap-3 pointer-events-none">
                {toasts.map(t => (
                    <div key={t.id} className={`px-4 py-3 ${t.type === 'error' ? 'bg-red-500/20 border-red-500/50 text-red-200' : t.type === 'warning' ? 'bg-yellow-500/20 border-yellow-500/50 text-yellow-200' : 'bg-emerald-500/20 border-emerald-500/50 text-emerald-200'} backdrop-blur-xl border rounded-2xl shadow-2xl text-[13px] font-medium flex items-center gap-2.5 animate-fade-in mx-4 max-w-sm text-center transition-all`}>
                        {t.type === 'error' ? <LucideIcons.ShieldAlert className="w-4 h-4" /> : t.type === 'warning' ? <LucideIcons.AlertTriangle className="w-4 h-4" /> : <LucideIcons.CheckCircle className="w-4 h-4" />}
                        {t.msg}
                    </div>
                ))}
            </div>
        </>
    );
}
