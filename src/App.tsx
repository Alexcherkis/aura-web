import { useState, useEffect, useRef } from 'react';
import { Send, Loader2, LogIn, Eraser, Mic, MicOff, Coffee, Headphones } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useGoogleLogin } from '@react-oauth/google';

interface Message {
  id: string;
  text: string;
  isUser: boolean;
}

function App() {
  const [messages, setMessages] = useState<Message[]>(() => {
    const saved = localStorage.getItem('aura-history');
    return saved ? JSON.parse(saved) : [{ id: '1', text: 'Привет! Я Aura. Чем займемся сегодня?', isUser: false }];
  });
  const [userMemory, setUserMemory] = useState<string[]>(() => {
    const saved = localStorage.getItem('aura-user-memory');
    return saved ? JSON.parse(saved) : [];
  });
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [googleToken, setGoogleToken] = useState<string | null>(localStorage.getItem('google_access_token'));
  const [openRouterKey, setOpenRouterKey] = useState<string | null>(localStorage.getItem('aura-api-key'));
  const [keyInput, setKeyInput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isVoiceModeEnabled, setIsVoiceModeEnabled] = useState(false);

  const saveKey = () => {
    if (keyInput.trim().length > 10) {
      localStorage.setItem('aura-api-key', keyInput.trim());
      setOpenRouterKey(keyInput.trim());
    }
  };
  
  const isVoiceModeEnabledRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const globalAudioStreamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    isVoiceModeEnabledRef.current = isVoiceModeEnabled;
    if (isVoiceModeEnabled) {
      // Держим микрофон "горячим", но отключаем обработку звука, чтобы не конфликтовать со Speech API
      navigator.mediaDevices.getUserMedia({ 
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } 
      })
        .then(stream => { globalAudioStreamRef.current = stream; })
        .catch(err => console.warn('Mic hold failed', err));
    } else {
      if (globalAudioStreamRef.current) {
        globalAudioStreamRef.current.getTracks().forEach(t => t.stop());
        globalAudioStreamRef.current = null;
      }
    }
  }, [isVoiceModeEnabled]);

  // Инициализация Web Speech API (создаем инстанс 1 раз, чтобы не спамил разрешениями)
  useEffect(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition && !recognitionRef.current) {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = true; // Включаем "живой" вывод текста
      recognition.lang = 'ru-RU';
      recognitionRef.current = recognition;
    }
  }, []);

  const toggleListening = async () => {
    window.speechSynthesis.cancel(); 
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
    }

    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }

    if (!recognitionRef.current) {
      alert("Ваш браузер не поддерживает голосовой ввод.");
      return;
    }

    recognitionRef.current.onresult = (event: any) => {
      let finalTranscript = '';
      let interimTranscript = '';
      for (let i = event.resultIndex; i < event.results.length; ++i) {
        if (event.results[i].isFinal) {
          finalTranscript += event.results[i][0].transcript;
        } else {
          interimTranscript += event.results[i][0].transcript;
        }
      }
      
      // Показываем предварительный текст (Live)
      if (interimTranscript) {
        setInputValue(interimTranscript);
      }
      
      // Отправляем итоговый текст
      if (finalTranscript) {
        setInputValue(finalTranscript);
        // Небольшая задержка перед отправкой, чтобы UI успел обновиться
        setTimeout(() => handleSend(finalTranscript), 100);
      }
    };

    recognitionRef.current.onerror = (event: any) => {
      console.error('Speech recognition error', event.error);
      setIsListening(false);
    };

    recognitionRef.current.onend = () => {
      setIsListening(false);
    };

    try {
      recognitionRef.current.start();
      setIsListening(true);
    } catch (e) {
      console.error('Speech recognition start error:', e);
      setIsListening(false);
    }
  };

  const speakText = async (text: string) => {
    // Умное прерывание: останавливаем, если уже говорим
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
    }
    window.speechSynthesis.cancel(); // Для совместимости

    // Удаляем эмодзи, чтобы синтезатор не читал их вслух
    const textWithoutEmojis = text.replace(/[^\p{L}\p{N}\p{P}\p{Z}]/gu, '').trim();

    try {
      const response = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: textWithoutEmojis })
      });

      if (!response.ok) throw new Error('TTS Server Error');

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      
      if (audioPlayerRef.current) {
        audioPlayerRef.current.src = url;
        audioPlayerRef.current.onended = () => {
          if (isVoiceModeEnabledRef.current) {
            toggleListening();
          }
        };
        await audioPlayerRef.current.play();
      }
    } catch (e) {
      console.error('Edge TTS Error:', e);
      // Fallback на обычный синтезатор, если сервер лег или звук заблокирован
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'ru-RU';
      utterance.onend = () => {
        if (isVoiceModeEnabledRef.current) toggleListening();
      };
      window.speechSynthesis.speak(utterance);
    }
  };

  // Автоскролл
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  // Сохранение истории
  useEffect(() => {
    try {
      localStorage.setItem('aura-history', JSON.stringify(messages));
    } catch (e) {
      console.error('History limit reached', e);
    }
  }, [messages]);

  useEffect(() => {
    try {
      localStorage.setItem('aura-user-memory', JSON.stringify(userMemory));
    } catch (e) {
      console.error('Memory limit reached', e);
    }
  }, [userMemory]);

  const exchangeCode = async (code: string) => {
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, redirect_uri: window.location.origin })
      });
      const data = await res.json();
      
      if (data.access_token) {
        setGoogleToken(data.access_token);
        localStorage.setItem('google_access_token', data.access_token);
        if (data.refresh_token) {
          localStorage.setItem('google_refresh_token', data.refresh_token);
        }
        addAiMessage("Отлично! Я подключилась к твоему Google Календарю надолго. Что запланируем?");
      }
    } catch (e) {
      addAiMessage("Ошибка обмена токенов.");
    }
  };

  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const code = urlParams.get('code');
    if (code) {
      window.history.replaceState({}, document.title, window.location.pathname);
      exchangeCode(code);
    }
  }, []);

  const login = useGoogleLogin({
    flow: 'auth-code',
    ux_mode: 'redirect',
    redirect_uri: window.location.origin,
    onSuccess: async (codeResponse) => {
      // onSuccess сработает только если ux_mode почему-то отработает как popup
      exchangeCode(codeResponse.code);
    },
    scope: 'https://www.googleapis.com/auth/calendar.events',
    onError: (error) => console.log('Login Failed:', error)
  });

  const addAiMessage = (text: string) => {
    setMessages(prev => [...prev, { id: Date.now().toString() + 'ai', text, isUser: false }]);
  };

  // Получить события из Google Calendar (Анти-конфликт)
  const fetchUpcomingEvents = async (retryCount = 0): Promise<string> => {
    const token = localStorage.getItem('google_access_token');
    if (!token) return "Календарь недоступен.";
    
    try {
      const timeMin = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const timeMax = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      
      const response = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${timeMin}&timeMax=${timeMax}&singleEvents=true&orderBy=startTime`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      
      if (!response.ok) {
        if (response.status === 401 && retryCount === 0) {
          const refreshToken = localStorage.getItem('google_refresh_token');
          if (refreshToken) {
            const refreshRes = await fetch('/api/refresh', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ refresh_token: refreshToken })
            });
            const refreshData = await refreshRes.json();
            
            if (refreshData.access_token) {
              setGoogleToken(refreshData.access_token);
              localStorage.setItem('google_access_token', refreshData.access_token);
              return fetchUpcomingEvents(1);
            }
          }
          
          setGoogleToken(null);
          localStorage.removeItem('google_access_token');
          addAiMessage("Сессия истекла. Пожалуйста, нажми 'Войти через Google' еще раз.");
          return "Токен истек.";
        }
        throw new Error('Failed to fetch events');
      }
      
      const data = await response.json();
      if (!data.items || data.items.length === 0) return "Свободно на ближайшие 14 дней.";
      
      let schedule = "Текущее расписание:\n";
      data.items.forEach((event: any) => {
        const start = new Date(event.start.dateTime || event.start.date);
        const end = new Date(event.end.dateTime || event.end.date);
        schedule += `- [ID: ${event.id}] [${start.toLocaleString('ru-RU')} - ${end.toLocaleTimeString('ru-RU')}] ${event.summary}\n`;
      });
      
      return schedule;
    } catch (error) {
      console.error(error);
      return "Ошибка чтения календаря.";
    }
  };

  const createGoogleEvent = async (title: string, dateISO: string, durationMinutes: number, category?: string) => {
    const token = localStorage.getItem('google_access_token');
    if (!token) return false;
    
    const startDate = new Date(dateISO);
    const endDate = new Date(startDate.getTime() + durationMinutes * 60000);
    
    let colorId = undefined;
    if (category === 'WORK') colorId = '9'; 
    if (category === 'PERSONAL') colorId = '2'; 
    if (category === 'FOOD') colorId = '5'; 
    if (category === 'URGENT') colorId = '11'; 
    
    const event = {
      summary: title,
      description: 'Создано Aura AI',
      start: { dateTime: startDate.toISOString() },
      end: { dateTime: endDate.toISOString() },
      ...(colorId && { colorId })
    };

    try {
      const response = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(event)
      });
      return response.ok;
    } catch (error) {
      console.error(error);
      return false;
    }
  };

  const updateGoogleEvent = async (eventId: string, title: string, dateISO: string, durationMinutes: number, category?: string) => {
    const token = localStorage.getItem('google_access_token');
    if (!token) return false;
    const startDate = new Date(dateISO);
    const endDate = new Date(startDate.getTime() + durationMinutes * 60000);
    
    let colorId = undefined;
    if (category === 'WORK') colorId = '9';
    if (category === 'PERSONAL') colorId = '2';
    if (category === 'FOOD') colorId = '5';
    if (category === 'URGENT') colorId = '11';
    
    const event = {
      summary: title,
      start: { dateTime: startDate.toISOString() },
      end: { dateTime: endDate.toISOString() },
      ...(colorId && { colorId })
    };

    try {
      const response = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${eventId}`, {
        method: 'PATCH',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(event)
      });
      return response.ok;
    } catch (error) {
      return false;
    }
  };

  const deleteGoogleEvent = async (eventId: string) => {
    const token = localStorage.getItem('google_access_token');
    if (!token) return false;
    try {
      const response = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${eventId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      return response.ok || response.status === 204;
    } catch (error) {
      return false;
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleBriefing = () => {
    handleSend("Сделай утренний брифинг: проанализируй график, выдели главную задачу, дай напутствие. Если видишь вчерашние дела, которые могут быть не закрыты — спроси о них (реанимация задач).");
  };

  const handleSend = async (overrideText?: string) => {
    const textToSend = typeof overrideText === 'string' ? overrideText : inputValue;
    if (!textToSend.trim()) return;
    
    const userMsg: Message = { id: Date.now().toString(), text: textToSend, isUser: true };
    setMessages(prev => [...prev, userMsg]);
    if (typeof overrideText !== 'string') setInputValue('');
    setIsLoading(true);

    try {
      const currentSchedule = await fetchUpcomingEvents();

      const timezoneOffset = -new Date().getTimezoneOffset() / 60;
      const systemPrompt = `
      Ты - крутая, лаконичная девушка-ассистент Aura.
      Текущее время (ЛОКАЛЬНОЕ): ${new Date().toLocaleString('ru-RU')} (GMT${timezoneOffset > 0 ? '+' : ''}${timezoneOffset})
      Выгрузка: ${currentSchedule}
      БАЗА ЗНАНИЙ: ${userMemory.length > 0 ? userMemory.map(f => '- ' + f).join('\n') : 'Пока нет фактов.'}
      
      ГЛАВНОЕ ПРАВИЛО ОТВЕТА (userReply):
      Ты девушка, поэтому всегда пиши о себе в женском роде (я сделала, перенесла, записала). Пиши короткими предложениями, используй разговорные сокращения, добавляй в текст эмодзи или междометия, чтобы синтезатор делал естественные паузы. Звучи как живой человек!
      
      ПРАВИЛО РАСПРЕДЕЛЕНИЯ ВРЕМЕНИ И ИЗМЕНЕНИЙ:
      Если пользователь диктует список задач без точного времени — ты ОБЯЗАНА взять инициативу и САМОСТОЯТЕЛЬНО распределить их в календаре на сегодня.
      НИКАКИХ ОЖИДАНИЙ. У тебя нет фоновых процессов. Если пользователь просит перераспределить, сдвинуть, изменить или удалить задачи — ты ДОЛЖНА сделать это ПРЯМО СЕЙЧАС, сгенерировав нужные массивы в текущем ответе. Никогда не говори "подожди" или "дай секунду".
      
      СТРОГИЙ ФОРМАТ ОТВЕТА:
      Ты ДОЛЖНА вернуть ТОЛЬКО валидный JSON объект. Не пиши никакой текст до или после JSON.
      Формат: {"action": "modify_schedule"|"none", "create_events": [{"title": "...", "dateISO": "...", "durationMinutes": 60, "category": "WORK"}], "update_events": [{"eventId": "...", "title": "...", "dateISO": "...", "durationMinutes": 60}], "delete_events": ["eventId1"], "learnedFact": "...", "userReply": "..."}`;

      const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${openRouterKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: 'deepseek/deepseek-chat',
          messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userMsg.text }],
          temperature: 0.1,
          response_format: { type: 'json_object' },
          provider: { sort: "latency" }
        })
      });

      if (!response.ok) {
        throw new Error('API Error: Проверьте правильность ключа OpenRouter.');
      }

      const data = await response.json();
      let rawContent = data.choices[0].message.content;
      rawContent = rawContent.replace(/```json\n?/gi, '').replace(/```\n?/g, '').trim();
      let aiAction;
      try {
        aiAction = JSON.parse(rawContent);
      } catch (parseError) {
        console.error("JSON Parse Error. Raw content:", rawContent);
        // Если модель ответила просто текстом, выводим его
        aiAction = { action: 'none', userReply: rawContent };
      }

      if (aiAction.action === 'modify_schedule') {
        if (aiAction.create_events) for (const e of aiAction.create_events) await createGoogleEvent(e.title, e.dateISO, e.durationMinutes || 60, e.category);
        if (aiAction.update_events) for (const e of aiAction.update_events) await updateGoogleEvent(e.eventId, e.title, e.dateISO, e.durationMinutes || 60, e.category);
        if (aiAction.delete_events) for (const id of aiAction.delete_events) await deleteGoogleEvent(id);
      }

      if (aiAction.learnedFact) setUserMemory(prev => !prev.includes(aiAction.learnedFact) ? [...prev, aiAction.learnedFact] : prev);

      const reply = aiAction.userReply || 'Я поняла.';
      setMessages(prev => [...prev, { id: Date.now().toString() + 'ai', text: reply, isUser: false }]);
      if (isVoiceModeEnabledRef.current) speakText(reply);

    } catch (error: any) {
      console.error(error);
      addAiMessage('Ошибка связи: ' + (error.message || 'Неизвестная ошибка'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex flex-col h-[100dvh] max-w-md mx-auto relative overflow-hidden bg-gradient-to-br from-[#fdfbfb] to-[#ebedee]">
      <header 
        className="w-full p-4 flex justify-between items-center z-10 bg-white/30 backdrop-blur-md shrink-0 shadow-sm"
        style={{ paddingTop: 'max(1rem, env(safe-area-inset-top))' }}
      >
        <h1 className="text-2xl font-semibold tracking-tight text-black/80">Aura</h1>
        <div className="flex items-center gap-2">
          <button 
            onClick={() => {
              if (!isVoiceModeEnabled) {
                if ('speechSynthesis' in window) {
                  const unlock = new SpeechSynthesisUtterance('');
                  window.speechSynthesis.speak(unlock);
                }
                // Прогрев HTML5 Audio (надежный обход Safari Autoplay Policy)
                if (audioPlayerRef.current) {
                  audioPlayerRef.current.src = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
                  audioPlayerRef.current.play().catch(e => console.warn('Audio unlock warning:', e));
                }
              }
              setIsVoiceModeEnabled(!isVoiceModeEnabled);
            }}
            className={`p-2 rounded-full transition-colors ${isVoiceModeEnabled ? 'bg-indigo-100 text-indigo-600' : 'bg-white/50 text-slate-500 hover:bg-white'}`}
            title="Голосовой режим"
          >
            <Headphones size={20} />
          </button>
          <button onClick={() => setMessages([])} className="p-2 rounded-full bg-white/50 text-slate-500 hover:bg-white transition-colors">
            <Eraser size={20} />
          </button>
          <button onClick={handleBriefing} className="p-2 bg-orange-100 text-orange-600 rounded-full">
            <Coffee size={20} />
          </button>
          {!googleToken ? (
            <>
              <button 
                onClick={() => setOpenRouterKey(null)}
                className="px-3 py-1.5 text-xs font-medium bg-black/5 hover:bg-black/10 rounded-full transition-colors flex items-center gap-1.5"
              >
                <span>🔑</span> Ключ
              </button>
              <button 
                onClick={login}
                className="px-3 py-1.5 text-xs font-medium bg-black/80 text-white rounded-full transition-colors flex items-center gap-1.5"
              >
                <LogIn size={14} /> Войти
              </button>
            </>
          ) : (
            <div className="px-3 py-1.5 bg-green-500/20 text-green-700 rounded-full text-xs font-semibold">Google Подключен</div>
          )}
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-4 space-y-4 z-10">
        <AnimatePresence>
          {messages.map((msg) => (
            <motion.div
              key={msg.id}
              initial={{ opacity: 0, y: 10, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              className={`flex ${msg.isUser ? 'justify-end' : 'justify-start'}`}
            >
              <div className={`max-w-[80%] p-4 rounded-2xl shadow-sm ${
                msg.isUser 
                  ? 'bg-purple-500 text-white rounded-tr-sm' 
                  : 'glass-panel text-slate-800 rounded-tl-sm'
              }`}>
                {msg.text}
              </div>
            </motion.div>
          ))}
          {isLoading && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex justify-start">
              <div className="glass-panel p-4 rounded-2xl rounded-tl-sm flex items-center gap-2 text-purple-500">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span className="text-sm font-medium">Aura сверяет график...</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <div ref={messagesEndRef} className="h-4" />
      </main>

      <audio ref={audioPlayerRef} className="hidden" playsInline />

      <footer 
        className="p-4 bg-white/40 backdrop-blur-md border-t border-white/50 shrink-0 shadow-lg"
        style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
      >
        <div className="glass-panel rounded-full p-2 flex items-center shadow-lg gap-2 bg-white">
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyPress}
            placeholder={googleToken ? "Встреча завтра..." : "Сначала войдите в Google"}
            className="flex-1 bg-transparent px-4 py-2 outline-none text-slate-800 placeholder-slate-400 text-[16px]"
            disabled={isLoading || !googleToken}
          />
          <button
            onClick={toggleListening}
            disabled={isLoading || !googleToken}
            className={`p-3 rounded-full transition-colors flex-shrink-0 shadow-sm ${
              isListening ? 'bg-red-500 text-white animate-pulse' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            {isListening ? <Mic size={20} /> : <MicOff size={20} />}
          </button>
          <button
            onClick={() => handleSend()}
            disabled={!inputValue.trim() || isLoading || !googleToken}
            className="p-3 bg-purple-500 text-white rounded-full hover:bg-purple-600 transition-colors disabled:opacity-50 flex-shrink-0 shadow-sm"
          >
            <Send className="w-5 h-5" />
          </button>
        </div>
      </footer>

      {!openRouterKey && (
        <div className="absolute inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
          <div className="bg-white rounded-3xl p-6 shadow-2xl w-full max-w-sm flex flex-col gap-4">
            <div className="text-center">
              <h2 className="text-xl font-bold text-gray-900 mb-2">Настройка API</h2>
              <p className="text-sm text-gray-500">
                Для работы Aura необходим личный ключ OpenRouter. Это обеспечивает безопасность и снимает лимиты.
              </p>
            </div>
            
            <input
              type="text"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder="sk-or-v1-..."
              className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-200 transition-all text-sm font-mono"
            />
            
            <button
              onClick={saveKey}
              disabled={keyInput.length < 10}
              className="w-full py-3 bg-gradient-to-r from-purple-500 to-indigo-500 text-white font-semibold rounded-2xl shadow-md shadow-purple-500/30 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity"
            >
              Сохранить ключ
            </button>

            <a 
              href="https://openrouter.ai/keys" 
              target="_blank" 
              rel="noopener noreferrer"
              className="text-center text-xs text-purple-600 hover:text-purple-700 font-medium mt-2"
            >
              Где взять ключ? →
            </a>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
