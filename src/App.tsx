import { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  FileText, 
  Upload, 
  Loader2, 
  BookOpen, 
  BrainCircuit, 
  CheckCircle2, 
  ChevronRight, 
  RefreshCcw,
  X,
  Trophy,
  ArrowRight,
  LayoutDashboard,
  LogOut,
  LogIn,
  Save,
  History,
  Clock,
  Volume2,
  VolumeX,
  MessageSquare,
  CreditCard,
  Send,
  Sparkles,
  Download,
  Image as ImageIcon
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { jsPDF } from 'jspdf';
import { AppState, SyllabusAnalysis, MCQ, ChatMessage } from './types';
import { extractTextFromPDF } from './lib/pdfUtils';
import { analyzeSyllabus, chatWithSyllabus, generateVisualAidImage } from './services/geminiService';
import { auth, signInWithGoogle, logout, db } from './lib/firebase';
import { onAuthStateChanged, User } from 'firebase/auth';
import { collection, addDoc, query, where, getDocs, serverTimestamp, orderBy, limit } from 'firebase/firestore';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [state, setState] = useState<AppState>(AppState.IDLE);
  const [analysis, setAnalysis] = useState<SyllabusAnalysis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [currentQuizIndex, setCurrentQuizIndex] = useState(0);
  const [quizScore, setQuizScore] = useState(0);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [showExplanation, setShowExplanation] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [savedSessions, setSavedSessions] = useState<any[]>([]);
  const [timeLeft, setTimeLeft] = useState(30);
  const [language, setLanguage] = useState<'english' | 'hinglish'>('english');
  const [lastExtractedText, setLastExtractedText] = useState<string>('');

  const [activeTab, setActiveTab] = useState<'study' | 'quiz' | 'history' | 'flashcards' | 'chat' | 'visuals'>('study');
  const [currentFlashcardIndex, setCurrentFlashcardIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [isChatLoading, setIsChatLoading] = useState(false);
  const [visualAidImages, setVisualAidImages] = useState<Record<number, string>>({});
  const [isGeneratingImage, setIsGeneratingImage] = useState<number | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        fetchHistory(currentUser.uid);
      }
    });
    return () => unsubscribe();
  }, []);

  const [isSpeaking, setIsSpeaking] = useState(false);

  const toggleSpeech = () => {
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
    } else if (analysis) {
      const text = `${analysis.title}. ${analysis.summary}. Key topics include: ${analysis.keyTopics.join(', ')}`;
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.onend = () => setIsSpeaking(false);
      window.speechSynthesis.speak(utterance);
      setIsSpeaking(true);
    }
  };

  const toggleLanguage = async (newLang: 'english' | 'hinglish') => {
    if (newLang === language) return;
    setLanguage(newLang);
    
    // If we have text, we can re-analyze in the new language
    if (lastExtractedText && analysis) {
      setState(AppState.ANALYZING);
      try {
        const result = await analyzeSyllabus(lastExtractedText, newLang);
        setAnalysis(result);
        setState(AppState.READY);
      } catch (err) {
        setError('Failed to refresh content in ' + newLang);
        setState(AppState.READY);
      }
    }
  };

  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (state === AppState.QUIZ && !showExplanation && currentQuizIndex < (analysis?.quiz.length || 0)) {
      if (timeLeft > 0) {
        timer = setTimeout(() => setTimeLeft(prev => prev - 1), 1000);
      } else {
        // Time ran out
        handleQuizAnswer('__TIMEOUT__');
      }
    }
    return () => clearTimeout(timer);
  }, [state, timeLeft, showExplanation, currentQuizIndex, analysis]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || !analysis || isChatLoading) return;

    const userMessage: ChatMessage = { role: 'user', content: chatInput };
    setChatMessages(prev => [...prev, userMessage]);
    setChatInput('');
    setIsChatLoading(true);

    try {
      const history = chatMessages.map(msg => ({
        role: msg.role === 'user' ? 'user' as const : 'model' as const,
        parts: [{ text: msg.content }]
      }));
      
      const syllabusContext = `Title: ${analysis.title}\nSummary: ${analysis.summary}\nTopics: ${analysis.keyTopics.join(', ')}`;
      const aiResponse = await chatWithSyllabus(chatInput, history, syllabusContext);
      
      setChatMessages(prev => [...prev, { role: 'ai', content: aiResponse }]);
    } catch (err) {
      console.error("Chat Error:", err);
      setChatMessages(prev => [...prev, { role: 'ai', content: "Sorry, I'm having trouble connecting right now. Please try again." }]);
    } finally {
      setIsChatLoading(false);
    }
  };

  const handleGenerateVisual = async (index: number, prompt: string) => {
    if (visualAidImages[index] || isGeneratingImage !== null) return;
    
    setIsGeneratingImage(index);
    try {
      const url = await generateVisualAidImage(prompt);
      setVisualAidImages(prev => ({ ...prev, [index]: url }));
    } catch (err) {
      console.error("Visual generation error:", err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to generate visual aid image.';
      setError(errorMessage);
    } finally {
      setIsGeneratingImage(null);
    }
  };

  const downloadStudyGuide = () => {
    if (!analysis) {
      setError("No analysis available to download.");
      return;
    }

    try {
      const doc = new jsPDF();
      const pageWidth = doc.internal.pageSize.getWidth();
      const margin = 20;
      const contentWidth = pageWidth - 2 * margin;
      let y = 20;

      const checkNewPage = (height: number) => {
        if (y + height > 280) {
          doc.addPage();
          y = 20;
          return true;
        }
        return false;
      };

      const addTitle = (text: string, size = 18) => {
        doc.setFontSize(size);
        doc.setFont('helvetica', 'bold');
        const lines = doc.splitTextToSize(text, contentWidth);
        checkNewPage(lines.length * size * 0.5);
        doc.text(lines, margin, y);
        y += (lines.length * (size * 0.4)) + 10;
      };

      const addHeading = (text: string) => {
        checkNewPage(15);
        doc.setFontSize(14);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(79, 70, 229); // Indigo-600
        doc.text(text, margin, y);
        y += 10;
        doc.setTextColor(0, 0, 0);
      };

      const addParagraph = (text: string) => {
        doc.setFontSize(10);
        doc.setFont('helvetica', 'normal');
        const lines = doc.splitTextToSize(text, contentWidth);
        
        lines.forEach((line: string) => {
          checkNewPage(7);
          doc.text(line, margin, y);
          y += 6;
        });
        y += 4;
      };

      // Header
      doc.setFontSize(8);
      doc.setTextColor(150);
      doc.text("AI Study Guide - Powered by Gemini", pageWidth - margin, 10, { align: 'right' });
      doc.setTextColor(0);

      // Title
      addTitle(analysis.title);
      
      // Summary
      addHeading("Executive Summary");
      addParagraph(analysis.summary);

      // Key Topics
      addHeading("Key Learning Objectives");
      analysis.keyTopics.forEach((topic, i) => {
        addParagraph(`${i + 1}. ${topic}`);
      });

      // Q&A
      addHeading("Comprehensive Q&A");
      analysis.qaPairs.forEach((pair, i) => {
        doc.setFont('helvetica', 'bold');
        addParagraph(`Q${i + 1}: ${pair.question}`);
        doc.setFont('helvetica', 'normal');
        addParagraph(`A${i + 1}: ${pair.answer}`);
        y += 2;
      });

      // Flashcards
      if (analysis.flashcards && analysis.flashcards.length > 0) {
          addHeading("Essential Flashcards");
          analysis.flashcards.forEach((card, i) => {
            addParagraph(`${i + 1}. [${card.front}] : ${card.back}`);
          });
      }

      doc.save(`${analysis.title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_study_guide.pdf`);
    } catch (err) {
      console.error("PDF Download Error:", err);
      setError("Failed to download PDF. If you are in the preview, please try opening the application in a new tab first.");
    }
  };

  const fetchHistory = async (userId: string) => {
    try {
      const q = query(
        collection(db, 'sessions'), 
        where('userId', '==', userId),
        orderBy('createdAt', 'desc'),
        limit(10)
      );
      const querySnapshot = await getDocs(q);
      const sessions = querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setSavedSessions(sessions);
    } catch (err) {
      console.error("Error fetching history:", err);
    }
  };

  const saveSession = async () => {
    if (!user || !analysis) return;
    setIsSaving(true);
    try {
      await addDoc(collection(db, 'sessions'), {
        ...analysis,
        userId: user.uid,
        createdAt: serverTimestamp()
      });
      await fetchHistory(user.uid);
      setIsSaving(false);
    } catch (err) {
      console.error("Error saving session:", err);
      setIsSaving(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement> | React.DragEvent) => {
    if (!user) {
      setError('Please sign in to upload and analyze your syllabus.');
      return;
    }

    let file: File | null = null;
    if ('files' in e.target && e.target.files) {
      file = e.target.files[0];
    } else if ('dataTransfer' in e) {
      e.preventDefault();
      file = e.dataTransfer.files[0];
    }

    if (!file || file.type !== 'application/pdf') {
      setError('Please upload a valid PDF file.');
      return;
    }

    setError(null);
    setState(AppState.EXTRACTING);
    setAnalysis(null);
    setVisualAidImages({});
    setChatMessages([]);
    setCurrentFlashcardIndex(0);
    setIsFlipped(false);

    try {
      const text = await extractTextFromPDF(file);
      setLastExtractedText(text);
      setState(AppState.ANALYZING);
      const result = await analyzeSyllabus(text, language);
      setAnalysis(result);
      setState(AppState.READY);
      setActiveTab('study');
    } catch (err) {
      setError('Failed to process the PDF. Please try again with a different file.');
      setState(AppState.IDLE);
      console.error(err);
    }
  };

  const resetApp = () => {
    setState(AppState.IDLE);
    setAnalysis(null);
    setError(null);
    setCurrentQuizIndex(0);
    setQuizScore(0);
    setActiveTab('study');
    setLastExtractedText('');
    setVisualAidImages({});
    setChatMessages([]);
    setCurrentFlashcardIndex(0);
    setIsFlipped(false);
  };

  const startQuiz = () => {
    setState(AppState.QUIZ);
    setCurrentQuizIndex(0);
    setQuizScore(0);
    setActiveTab('quiz');
    setTimeLeft(30);
  };

  const handleQuizAnswer = (option: string) => {
    if (showExplanation) return;
    setSelectedOption(option === '__TIMEOUT__' ? null : option);
    setShowExplanation(true);
    if (option !== '__TIMEOUT__' && option === analysis?.quiz[currentQuizIndex].correctAnswer) {
      setQuizScore(prev => prev + 1);
    }
  };

  const nextQuestion = () => {
    setSelectedOption(null);
    setShowExplanation(false);
    setTimeLeft(30);
    
    // Increment index always, the component will handle showing the results 
    // when currentQuizIndex >= analysis.quiz.length
    setCurrentQuizIndex(prev => prev + 1);
  };

  const regenerateQuiz = async () => {
    if (!analysis) return;
    
    setIsRegenerating(true);
    try {
      // We pass the summary and current title to ask for a fresh quiz
      const result = await analyzeSyllabus(`Please provide a NEW set of quiz questions for this topic: ${analysis.title}. Summary: ${analysis.summary}`, language);
      
      setAnalysis(prev => prev ? { ...prev, quiz: result.quiz } : result);
      setState(AppState.QUIZ);
      setCurrentQuizIndex(0);
      setQuizScore(0);
      setSelectedOption(null);
      setShowExplanation(false);
      setTimeLeft(30);
    } catch (err) {
      setError('Failed to regenerate quiz. Please try again.');
    } finally {
      setIsRegenerating(false);
    }
  };

  const handleLogin = async () => {
    try {
      setError(null);
      await signInWithGoogle();
      setIsMobileMenuOpen(false);
    } catch (err: any) {
      console.error("Login Error:", err);
      if (err.code === 'auth/popup-closed-by-user' || (err.message && err.message.includes('popup-closed-by-user'))) {
        setError('Login cancelled. Please keep the popup open to sign in.');
      } else {
        setError('Failed to sign in with Google. Please check your connection.');
      }
    }
  };

  const handleLogout = async () => {
    try {
      await logout();
      setIsMobileMenuOpen(false);
      resetApp();
    } catch (err) {
      console.error("Logout Error:", err);
      setError('Failed to sign out neatly. Please refresh.');
    }
  };

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 font-sans selection:bg-indigo-100 selection:text-indigo-900">
      {/* Mobile Top Bar */}
      <div className="lg:hidden fixed top-0 left-0 right-0 h-16 bg-white border-b border-slate-200 px-4 flex items-center justify-between z-50">
        <div className="flex items-center gap-2 text-indigo-600 font-bold text-lg" onClick={resetApp}>
          <BrainCircuit className="w-6 h-6" />
          <span>PrepMind</span>
        </div>
        <button 
          onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
          className="p-2 text-slate-600 hover:bg-slate-100 rounded-lg transition-colors border border-slate-200"
        >
          {isMobileMenuOpen ? <X className="w-6 h-6" /> : <div className="flex flex-col gap-1 w-6 items-end">
            <div className="h-0.5 w-6 bg-slate-600"></div>
            <div className="h-0.5 w-4 bg-slate-600"></div>
            <div className="h-0.5 w-5 bg-slate-600"></div>
          </div>}
        </button>
      </div>

      {/* Mobile Menu Overlay */}
      <AnimatePresence>
        {isMobileMenuOpen && (
          <motion.div 
            initial={{ opacity: 0, x: -100 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -100 }}
            className="lg:hidden fixed inset-0 bg-white z-[60] flex flex-col p-6"
          >
            <div className="flex items-center justify-between mb-8">
              <div className="flex items-center gap-3 text-indigo-600 font-bold text-xl">
                <BrainCircuit className="w-8 h-8" />
                <span>PrepMind</span>
              </div>
              <button 
                onClick={() => setIsMobileMenuOpen(false)}
                className="p-2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-8 h-8" />
              </button>
            </div>

            <nav className="flex-1 space-y-4">
              <button 
                onClick={() => { resetApp(); setIsMobileMenuOpen(false); }}
                className={`w-full flex items-center gap-4 px-4 py-4 rounded-xl font-bold ${state === AppState.IDLE ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600'}`}
              >
                <LayoutDashboard className="w-6 h-6" />
                Dashboard
              </button>
              <button 
                disabled={!analysis}
                onClick={() => { setState(AppState.READY); setActiveTab('study'); setIsMobileMenuOpen(false); }}
                className="w-full flex items-center gap-4 px-4 py-4 rounded-xl font-bold text-slate-600 disabled:opacity-40"
              >
                <BookOpen className="w-6 h-6" />
                Study Materials
              </button>
              <button 
                disabled={!analysis}
                onClick={() => { startQuiz(); setIsMobileMenuOpen(false); }}
                className="w-full flex items-center gap-4 px-4 py-4 rounded-xl font-bold text-slate-600 disabled:opacity-40"
              >
                <Trophy className="w-6 h-6" />
                Quiz Center
              </button>
              <button 
                disabled={!analysis}
                onClick={() => { setState(AppState.READY); setActiveTab('flashcards'); setIsMobileMenuOpen(false); }}
                className="w-full flex items-center gap-4 px-4 py-4 rounded-xl font-bold text-slate-600 disabled:opacity-40"
              >
                <CreditCard className="w-6 h-6" />
                Flashcards
              </button>
              <button 
                disabled={!analysis}
                onClick={() => { setState(AppState.READY); setActiveTab('chat'); setIsMobileMenuOpen(false); }}
                className="w-full flex items-center gap-4 px-4 py-4 rounded-xl font-bold text-slate-600 disabled:opacity-40"
              >
                <MessageSquare className="w-6 h-6" />
                AI Tutor Chat
              </button>
            </nav>

            <div className="pt-6 border-t border-slate-100">
              {user ? (
                <div className="space-y-4">
                  <div className="flex items-center gap-4">
                    <img src={user.photoURL || ''} className="w-12 h-12 rounded-full border-2 border-indigo-600" />
                    <div>
                      <p className="font-bold text-slate-900">{user.displayName}</p>
                      <p className="text-xs text-slate-500">{user.email}</p>
                    </div>
                  </div>
                  <button 
                    onClick={handleLogout}
                    className="w-full flex items-center justify-center gap-3 bg-red-50 text-red-600 p-4 rounded-xl font-bold hover:bg-red-100 transition-all border border-red-100"
                  >
                    <LogOut className="w-5 h-5" /> Sign Out
                  </button>
                </div>
              ) : (
                <button 
                  onClick={handleLogin}
                  className="w-full flex items-center justify-center gap-3 bg-indigo-600 text-white p-4 rounded-xl font-bold hover:bg-indigo-700 shadow-lg shadow-indigo-200"
                >
                  <LogIn className="w-6 h-6" /> Sign In
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Sidebar Navigation */}
      <aside className="w-64 bg-white border-r border-slate-200 flex flex-col sticky top-0 h-screen hidden lg:flex">
        <div className="p-6 border-b border-slate-100">
          <div className="flex items-center gap-3 text-indigo-600 font-bold text-xl cursor-pointer" onClick={resetApp}>
            <div className="w-9 h-9 bg-indigo-600 rounded-xl flex items-center justify-center text-white text-sm shadow-lg shadow-indigo-200">
              <BrainCircuit className="w-5 h-5" />
            </div>
            <span>PrepMind</span>
          </div>
        </div>
        
        <nav className="flex-1 p-4 space-y-1.5">
          <button 
            onClick={resetApp}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg font-medium transition-all ${state === AppState.IDLE ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-50'}`}
          >
            <LayoutDashboard className="w-5 h-5" />
            Dashboard
          </button>
          <button 
            disabled={!analysis}
            onClick={() => { setState(AppState.READY); setActiveTab('study'); }}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg font-medium transition-all ${state === AppState.READY && activeTab === 'study' ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed'}`}
          >
            <BookOpen className="w-5 h-5" />
            Study Materials
          </button>
          <button 
            disabled={!analysis}
            onClick={startQuiz}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg font-medium transition-all ${state === AppState.QUIZ || (state === AppState.READY && activeTab === 'quiz') ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed'}`}
          >
            <Trophy className="w-5 h-5" />
            Quiz Center
          </button>
          <button 
            disabled={!analysis}
            onClick={() => { setState(AppState.READY); setActiveTab('flashcards'); }}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg font-medium transition-all ${activeTab === 'flashcards' ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed'}`}
          >
            <CreditCard className="w-5 h-5" />
            Flashcards
          </button>
          <button 
            disabled={!analysis}
            onClick={() => { setState(AppState.READY); setActiveTab('chat'); }}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg font-medium transition-all ${activeTab === 'chat' ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed'}`}
          >
            <MessageSquare className="w-5 h-5" />
            AI Tutor Chat
          </button>
          <button 
            disabled={!analysis}
            onClick={() => { setState(AppState.READY); setActiveTab('visuals'); }}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg font-medium transition-all ${activeTab === 'visuals' ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed'}`}
          >
            <ImageIcon className="w-5 h-5" />
            Visual Aids
          </button>
          <button 
            disabled={!user}
            onClick={() => { setState(AppState.READY); setActiveTab('history'); }}
            className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg font-medium transition-all ${activeTab === 'history' ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed'}`}
          >
            <History className="w-5 h-5" />
            Saved Sessions
          </button>
          
          <div className="px-4 py-3 space-y-3">
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Response Language</p>
            <div className="flex bg-slate-100 p-1 rounded-xl">
              <button 
                onClick={() => toggleLanguage('english')}
                className={`flex-1 py-2 text-[10px] font-black uppercase rounded-lg transition-all ${language === 'english' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
              >
                English
              </button>
              <button 
                onClick={() => toggleLanguage('hinglish')}
                className={`flex-1 py-2 text-[10px] font-black uppercase rounded-lg transition-all ${language === 'hinglish' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
              >
                Hinglish
              </button>
            </div>
          </div>
        </nav>

        <div className="p-4 border-t border-slate-100 italic px-6 text-[10px] text-slate-400">
          Logged in as: {user?.email || 'Guest'}
        </div>

        <div className="p-4 border-t border-slate-100">
          {user ? (
            <div className="flex items-center gap-3 p-3 bg-slate-900 text-white rounded-2xl shadow-xl shadow-slate-200 group">
              <div className="w-10 h-10 rounded-full bg-indigo-600 border-2 border-slate-600 flex items-center justify-center font-bold text-white overflow-hidden">
                {user.photoURL ? <img src={user.photoURL} alt="avatar" referrerPolicy="no-referrer" /> : user.email?.charAt(0).toUpperCase()}
              </div>
              <div className="flex-1 overflow-hidden">
                <p className="text-sm font-semibold truncate">{user.displayName || 'Student User'}</p>
                <button onClick={handleLogout} className="text-[10px] text-slate-400 uppercase tracking-wider font-bold hover:text-red-400 transition-colors flex items-center gap-1">
                  <LogOut className="w-2.5 h-2.5" /> Sign Out
                </button>
              </div>
            </div>
          ) : (
            <button 
              onClick={handleLogin}
              className="w-full flex items-center justify-center gap-3 bg-indigo-600 text-white p-3 rounded-2xl font-bold hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-100"
            >
              <LogIn className="w-5 h-5" />
              Sign In
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col h-screen overflow-y-auto lg:mt-0 mt-16">
        {/* Top Header */}
        <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-4 lg:px-8 sticky top-0 z-40">
          <h1 className="text-sm lg:text-lg font-semibold text-slate-800 truncate pr-4">
            {analysis ? analysis.title : 'Syllabus Mastery'}
          </h1>
          <div className="flex items-center gap-4 shrink-0">
            <div className="hidden sm:flex items-center gap-2 bg-indigo-50 px-3 py-1.5 rounded-full border border-indigo-100">
              <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></div>
              <span className="text-[10px] lg:text-xs font-semibold text-indigo-700 uppercase tracking-tight">Gemini Connected</span>
            </div>
          </div>
        </header>

        {/* Page Content */}
        <div className="flex-1 p-4 lg:p-8">
          <div className="grid grid-cols-12 gap-8 max-w-7xl mx-auto">
            
            {/* Left Column: Upload & Context */}
            <div className="col-span-12 lg:col-span-4 flex flex-col gap-6">
              <motion.div 
                layout
                className="bg-white p-6 rounded-[2rem] border border-slate-200 shadow-sm"
              >
                <h2 className="text-[11px] font-bold uppercase tracking-[0.2em] text-slate-400 mb-5">Syllabus Input</h2>
                <div 
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={handleFileUpload}
                  onClick={() => fileInputRef.current?.click()}
                  className={`group relative border-2 border-dashed rounded-2xl p-8 flex flex-col items-center justify-center transition-all cursor-pointer h-48
                    ${state === AppState.IDLE || state === AppState.READY || state === AppState.QUIZ ? 'border-slate-200 bg-slate-50 hover:bg-white hover:border-indigo-400' : 'border-indigo-100 bg-indigo-50/30 opacity-60 pointer-events-none'}
                  `}
                >
                  <input type="file" ref={fileInputRef} onChange={handleFileUpload} accept=".pdf" className="hidden" />
                  <Upload className={`w-10 h-10 mb-3 transition-colors ${state === AppState.IDLE ? 'text-slate-300 group-hover:text-indigo-600' : 'text-indigo-400'}`} />
                  <p className="text-sm font-bold text-slate-600">{analysis ? 'Change Syllabus' : 'Drop Syllabus PDF'}</p>
                  <p className="text-[10px] text-slate-400 mt-1 uppercase font-bold">PDF Format • Max 20MB</p>
                </div>
                {error && (
                  <div className="mt-4 p-3 bg-red-50 text-red-600 rounded-xl text-xs font-medium border border-red-100 flex items-center gap-2">
                    <X className="w-4 h-4" /> {error}
                  </div>
                )}
              </motion.div>

              {(state === AppState.READY || state === AppState.QUIZ) && analysis && (
                <motion.div 
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="bg-white p-6 rounded-[2rem] border border-slate-200 shadow-sm flex-1 flex flex-col"
                >
                  <h2 className="text-[11px] font-bold uppercase tracking-[0.2em] text-slate-400 mb-5">Extracted Modules</h2>
                  <div className="space-y-3 overflow-y-auto max-h-[400px] pr-2 custom-scrollbar">
                    {analysis.keyTopics.map((topic, i) => (
                      <div key={i} className="flex items-center gap-3 p-4 bg-slate-50 rounded-xl border border-slate-100 hover:border-indigo-100 transition-colors">
                        <div className="text-[10px] font-black text-indigo-600 bg-indigo-50 w-6 h-6 flex items-center justify-center rounded-lg uppercase">
                          {String(i + 1).padStart(2, '0')}
                        </div>
                        <p className="text-sm font-semibold text-slate-700">{topic}</p>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}
            </div>

            {/* Right Column: AI Interaction Area */}
            <div className="col-span-12 lg:col-span-8">
              <AnimatePresence mode="wait">
                {state === AppState.IDLE && (
                  <motion.div 
                    key="idle-view"
                    initial={{ opacity: 0, scale: 0.98 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0 }}
                    className="bg-white rounded-[2rem] border border-slate-200 shadow-sm overflow-hidden h-full min-h-[500px] flex flex-col items-center justify-center p-12 text-center"
                  >
                    <div className="w-20 h-20 bg-indigo-50 rounded-3xl flex items-center justify-center mb-8 rotate-3">
                      <BrainCircuit className="w-10 h-10 text-indigo-600" />
                    </div>
                    <h2 className="text-4xl font-serif font-bold text-slate-900 mb-4">Unleash Academic <span className="italic text-indigo-600">Potential</span></h2>
                    <p className="text-slate-500 max-w-md mx-auto leading-relaxed">
                      Upload your syllabus and let PrepMind's AI generate a customized study guide and interactive quiz suite in seconds.
                    </p>
                    <div className="mt-10 flex gap-4">
                      <div className="flex -space-x-3">
                        {[1,2,3,4].map(i => (
                          <div key={i} className="w-10 h-10 rounded-full bg-slate-100 border-4 border-white flex items-center justify-center text-xs font-bold text-slate-400">
                            {String.fromCharCode(65 + i)}
                          </div>
                        ))}
                      </div>
                      <div className="text-left">
                        <p className="text-xs font-bold text-slate-700">Join 2,400+ Students</p>
                        <p className="text-[10px] text-slate-400 uppercase font-black">Acing exams daily</p>
                      </div>
                    </div>
                  </motion.div>
                )}

                {(state === AppState.EXTRACTING || state === AppState.ANALYZING) && (
                  <motion.div 
                    key="loading-view"
                    className="bg-white rounded-[2rem] border border-slate-200 shadow-sm h-full min-h-[500px] flex flex-col items-center justify-center p-12 text-center"
                  >
                    <div className="relative mb-8">
                      <div className="w-20 h-20 bg-indigo-50 rounded-full flex items-center justify-center">
                        <Loader2 className="w-10 h-10 text-indigo-600 animate-spin" />
                      </div>
                      <div className="absolute -inset-2 bg-indigo-100/50 rounded-full blur-xl animate-pulse -z-10"></div>
                    </div>
                    <h3 className="text-2xl font-bold text-slate-900 mb-2">
                      {state === AppState.EXTRACTING ? 'Compiling PDF Resources' : 'Generating Neural Map'}
                    </h3>
                    <p className="text-slate-400 text-sm max-w-xs mx-auto">
                      Our engines are processing your curriculum to build the perfect prep suite.
                    </p>
                  </motion.div>
                )}

                {(state === AppState.READY || state === AppState.QUIZ) && analysis && (
                  <motion.div 
                    key="active-view"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="bg-white rounded-[2rem] border border-slate-200 shadow-sm flex flex-col overflow-hidden min-h-[600px]"
                  >
                    {/* Tabs Header */}
                    <div className="p-2 lg:p-4 border-b border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center justify-between bg-slate-50/50 gap-4">
                      <div className="flex gap-1 bg-slate-200/50 p-1 rounded-xl overflow-x-auto no-scrollbar scroll-smooth">
                        <button 
                          onClick={() => { setState(AppState.READY); setActiveTab('study'); }}
                          className={`px-3 lg:px-5 py-2 rounded-lg text-xs lg:text-sm font-bold whitespace-nowrap transition-all ${activeTab === 'study' && state !== AppState.QUIZ ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                          Study Guide
                        </button>
                        <button 
                          onClick={startQuiz}
                          className={`px-3 lg:px-5 py-2 rounded-lg text-xs lg:text-sm font-bold whitespace-nowrap transition-all ${state === AppState.QUIZ || activeTab === 'quiz' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                          Quiz Center
                        </button>
                        <button 
                          onClick={() => { setState(AppState.READY); setActiveTab('flashcards'); }}
                          className={`px-3 lg:px-5 py-2 rounded-lg text-xs lg:text-sm font-bold whitespace-nowrap transition-all ${activeTab === 'flashcards' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                          Flashcards
                        </button>
                        <button 
                          onClick={() => { setState(AppState.READY); setActiveTab('chat'); }}
                          className={`px-3 lg:px-5 py-2 rounded-lg text-xs lg:text-sm font-bold whitespace-nowrap transition-all ${activeTab === 'chat' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                          AI Tutor
                        </button>
                        <button 
                          onClick={() => { setState(AppState.READY); setActiveTab('visuals'); }}
                          className={`px-3 lg:px-5 py-2 rounded-lg text-xs lg:text-sm font-bold whitespace-nowrap transition-all ${activeTab === 'visuals' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                          Visuals
                        </button>
                      </div>
                      <button 
                        onClick={regenerateQuiz}
                        disabled={isRegenerating}
                        className="bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-xl text-xs font-bold transition-all shadow-lg shadow-indigo-100 flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                        {isRegenerating ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCcw className="w-3 h-3" />}
                        <span className="sm:inline">Regenerate Quiz</span>
                      </button>
                    </div>

                    <div className="flex-1 p-4 lg:p-8">
                      {state === AppState.READY && activeTab === 'study' && (
                        <div className="space-y-8 max-w-3xl mx-auto">
                          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
                            <div className="space-y-4">
                              <h2 className="text-xl lg:text-3xl font-serif font-bold text-slate-900">{analysis.title}</h2>
                              <p className="text-sm lg:text-base text-slate-500 leading-relaxed italic border-l-4 border-indigo-100 pl-4 lg:pl-6 py-1">
                                {analysis.summary}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 lg:gap-3">
                              <button 
                                onClick={toggleSpeech}
                                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-[10px] lg:text-xs font-bold transition-all border ${isSpeaking ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-indigo-600 border-indigo-100 hover:bg-indigo-50'}`}
                              >
                                {isSpeaking ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                                <span className="hidden sm:inline">{isSpeaking ? 'Stop Audio' : 'Audio Summary'}</span>
                                <span className="sm:hidden">{isSpeaking ? 'Stop' : 'Audio'}</span>
                              </button>
                              <button 
                                onClick={saveSession}
                                disabled={isSaving}
                                className="flex items-center gap-2 bg-indigo-50 text-indigo-600 px-4 py-2.5 rounded-xl text-[10px] lg:text-xs font-bold hover:bg-indigo-100 transition-all border border-indigo-100 disabled:opacity-50"
                              >
                                {isSaving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
                                <span className="hidden sm:inline">{isSaving ? 'Saving...' : 'Save Session'}</span>
                                <span className="sm:hidden">{isSaving ? 'Saving' : 'Save'}</span>
                              </button>
                              <button 
                                onClick={downloadStudyGuide}
                                className="flex items-center gap-2 bg-slate-900 text-white px-4 py-2.5 rounded-xl text-[10px] lg:text-xs font-bold hover:bg-slate-800 transition-all shadow-lg"
                              >
                                <Download className="w-3 h-3" />
                                <span className="hidden sm:inline">Download PDF</span>
                                <span className="sm:hidden">PDF</span>
                              </button>
                            </div>
                        </div>

                        <div className="grid gap-6">
                            {analysis.qaPairs.map((pair, i) => (
                              <div key={i} className="group border-b border-slate-100 pb-8 last:border-0">
                                <h4 className="text-base font-bold text-slate-800 mb-3 flex items-start gap-3">
                                  <span className="w-6 h-6 shrink-0 bg-indigo-50 text-indigo-600 flex items-center justify-center rounded-lg text-xs font-black mt-0.5">Q</span>
                                  {pair.question}
                                </h4>
                                <div className="pl-9 text-slate-600 prose prose-indigo prose-sm max-w-none">
                                  <ReactMarkdown>{pair.answer}</ReactMarkdown>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {state === AppState.QUIZ && (
                        <div className="space-y-8 max-w-2xl mx-auto">
                          {currentQuizIndex < analysis.quiz.length ? (
                            <>
                              <div className="flex items-center justify-between gap-6">
                                <div className="space-y-2 flex-1">
                                  <span className="text-[10px] font-black text-indigo-600 uppercase tracking-widest bg-indigo-50 px-2 py-1 rounded">Quiz Session</span>
                                  <h3 className="text-2xl font-serif font-bold text-slate-900 leading-tight">
                                    {analysis.quiz[currentQuizIndex].question}
                                  </h3>
                                  <p className="text-xs font-bold text-slate-400 uppercase">Question {currentQuizIndex + 1} of {analysis.quiz.length}</p>
                                </div>
                                
                                <div className="relative w-20 h-20 shrink-0">
                                  <svg className="w-full h-full transform -rotate-90">
                                    <circle
                                      cx="40"
                                      cy="40"
                                      r="36"
                                      stroke="currentColor"
                                      strokeWidth="8"
                                      fill="transparent"
                                      className="text-slate-100"
                                    />
                                    <circle
                                      cx="40"
                                      cy="40"
                                      r="36"
                                      stroke="currentColor"
                                      strokeWidth="8"
                                      fill="transparent"
                                      strokeDasharray={36 * 2 * Math.PI}
                                      strokeDashoffset={36 * 2 * Math.PI * (1 - timeLeft / 30)}
                                      className={`transition-all duration-1000 ${timeLeft <= 5 ? 'text-red-500' : 'text-indigo-600'}`}
                                    />
                                  </svg>
                                  <div className="absolute inset-0 flex items-center justify-center font-black text-lg">
                                    {timeLeft}s
                                  </div>
                                </div>
                              </div>

                              <div className="space-y-3">
                                {analysis.quiz[currentQuizIndex].options.map((option, i) => (
                                  <button
                                    key={i}
                                    onClick={() => handleQuizAnswer(option)}
                                    disabled={showExplanation}
                                    className={`
                                      w-full p-5 rounded-2xl border-2 text-left transition-all flex items-center gap-4 relative overflow-hidden group
                                      ${!showExplanation ? 'border-slate-100 bg-white hover:border-indigo-400 hover:shadow-md' : ''}
                                      ${showExplanation && option === analysis.quiz[currentQuizIndex].correctAnswer ? 'border-indigo-500 bg-indigo-50/50' : ''}
                                      ${showExplanation && selectedOption === option && option !== analysis.quiz[currentQuizIndex].correctAnswer ? 'border-red-500 bg-red-50' : ''}
                                      ${showExplanation && option !== analysis.quiz[currentQuizIndex].correctAnswer && option !== selectedOption ? 'border-transparent opacity-50' : ''}
                                    `}
                                  >
                                    <div className={`
                                      w-8 h-8 rounded-xl flex items-center justify-center text-sm font-bold shrink-0 transition-all
                                      ${!showExplanation ? 'bg-slate-100 text-slate-500 group-hover:bg-indigo-600 group-hover:text-white' : ''}
                                      ${showExplanation && option === analysis.quiz[currentQuizIndex].correctAnswer ? 'bg-indigo-600 text-white' : ''}
                                      ${showExplanation && selectedOption === option && option !== analysis.quiz[currentQuizIndex].correctAnswer ? 'bg-red-600 text-white' : ''}
                                    `}>
                                      {String.fromCharCode(65 + i)}
                                    </div>
                                    <span className={`font-semibold ${showExplanation && option === analysis.quiz[currentQuizIndex].correctAnswer ? 'text-indigo-900' : 'text-slate-700'}`}>
                                      {option}
                                    </span>
                                  </button>
                                ))}
                              </div>

                              <AnimatePresence>
                                {showExplanation && (
                                  <motion.div 
                                    initial={{ opacity: 0, y: 10 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    className="p-6 rounded-3xl bg-slate-900 text-white shadow-2xl shadow-slate-400/20"
                                  >
                                    <div className="flex items-center gap-2 mb-3">
                                      {timeLeft === 0 && !selectedOption ? (
                                        <div className="bg-amber-400/20 text-amber-400 px-3 py-1 rounded-full text-[10px] font-black uppercase flex items-center gap-1.5">
                                          <Clock className="w-3 h-3" /> Time's Up
                                        </div>
                                      ) : selectedOption === analysis.quiz[currentQuizIndex].correctAnswer ? (
                                        <div className="bg-emerald-400/20 text-emerald-400 px-3 py-1 rounded-full text-[10px] font-black uppercase flex items-center gap-1.5">
                                          <CheckCircle2 className="w-3 h-3" /> Correct
                                        </div>
                                      ) : (
                                        <div className="bg-red-400/20 text-red-400 px-3 py-1 rounded-full text-[10px] font-black uppercase flex items-center gap-1.5">
                                          <X className="w-3 h-3" /> Incorrect
                                        </div>
                                      )}
                                    </div>
                                    <p className="text-slate-300 text-sm leading-relaxed mb-6 font-medium">
                                      {analysis.quiz[currentQuizIndex].explanation}
                                    </p>
                                    <button 
                                      onClick={nextQuestion}
                                      className="w-full bg-white text-slate-900 py-3.5 rounded-2xl font-bold hover:bg-slate-100 transition-all flex items-center justify-center gap-2"
                                    >
                                      {currentQuizIndex === analysis.quiz.length - 1 ? 'View Mastery Profile' : 'Next Challenge'}
                                      <ChevronRight className="w-4 h-4" />
                                    </button>
                                  </motion.div>
                                )}
                              </AnimatePresence>
                            </>
                          ) : (
                            <div className="text-center py-12">
                              <div className="w-24 h-24 bg-indigo-50 rounded-[2.5rem] flex items-center justify-center mx-auto mb-8 relative">
                                <Trophy className="w-12 h-12 text-indigo-600" />
                                <div className="absolute -top-1 -right-1 w-8 h-8 bg-amber-400 rounded-full flex items-center justify-center border-4 border-white shadow-lg">
                                  <CheckCircle2 className="w-4 h-4 text-white" />
                                </div>
                              </div>
                              <h3 className="text-3xl font-serif font-bold text-slate-900 mb-2">Curriculum Mastered</h3>
                              <div className="text-6xl font-black text-indigo-600 mb-6 tracking-tight">
                                {Math.round((quizScore / analysis.quiz.length) * 100)}%
                              </div>
                              <p className="text-slate-500 mb-10 max-w-sm mx-auto font-medium">
                                Excellent progress. You correctly identified {quizScore} out of {analysis.quiz.length} key concepts.
                              </p>
                              <div className="grid grid-cols-2 gap-4">
                                <button 
                                  onClick={() => { setState(AppState.READY); setActiveTab('study'); }}
                                  className="bg-indigo-600 text-white py-4 rounded-2xl font-bold hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-100"
                                >
                                  Return to Guide
                                </button>
                                <button 
                                  onClick={startQuiz}
                                  className="bg-slate-100 text-slate-600 py-4 rounded-2xl font-bold hover:bg-slate-200 transition-all"
                                >
                                  Retry Session
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                      {state === AppState.READY && activeTab === 'flashcards' && (
                        <div className="space-y-8 max-w-2xl mx-auto h-full flex flex-col items-center justify-center min-h-[400px]">
                          <div className="text-center mb-8">
                            <h2 className="text-2xl font-serif font-bold text-slate-900">Concept Flashcards</h2>
                            <p className="text-slate-500 text-sm">Flip cards to master core terms. {currentFlashcardIndex + 1} of {analysis.flashcards.length}</p>
                          </div>

                          <div 
                            className="perspective-1000 w-full max-w-md h-64 cursor-pointer group"
                            onClick={() => setIsFlipped(!isFlipped)}
                          >
                            <motion.div
                              animate={{ rotateY: isFlipped ? 180 : 0 }}
                              transition={{ duration: 0.6, type: "spring", stiffness: 260, damping: 20 }}
                              className="relative w-full h-full preserve-3d shadow-2xl rounded-[2.5rem]"
                            >
                              {/* Front */}
                              <div className="absolute inset-0 backface-hidden bg-white border border-slate-100 rounded-[2.5rem] flex flex-col items-center justify-center p-8 text-center">
                                <span className="text-[10px] font-black text-indigo-500 uppercase tracking-widest mb-4">Concept</span>
                                <h3 className="text-2xl font-bold text-slate-800">{analysis.flashcards[currentFlashcardIndex].front}</h3>
                                <p className="text-xs text-slate-400 mt-6 font-bold uppercase">Click to Reveal</p>
                              </div>
                              {/* Back */}
                              <div 
                                className="absolute inset-0 backface-hidden bg-indigo-600 rounded-[2.5rem] flex flex-col items-center justify-center p-8 text-center text-white rotate-y-180"
                              >
                                <span className="text-[10px] font-black text-indigo-200 uppercase tracking-widest mb-4">Definition</span>
                                <p className="text-lg leading-relaxed">{analysis.flashcards[currentFlashcardIndex].back}</p>
                                <p className="text-xs text-indigo-200 mt-6 font-bold uppercase">Click to Hide</p>
                              </div>
                            </motion.div>
                          </div>

                          <div className="flex items-center gap-4 mt-12">
                            <button 
                              onClick={(e) => {
                                e.stopPropagation();
                                setIsFlipped(false);
                                setCurrentFlashcardIndex(prev => Math.max(0, prev - 1));
                              }}
                              disabled={currentFlashcardIndex === 0}
                              className="p-3 rounded-2xl bg-white border border-slate-100 text-slate-400 hover:text-indigo-600 hover:border-indigo-100 transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                            >
                              <ChevronRight className="w-6 h-6 rotate-180" />
                            </button>
                            <div className="flex gap-2">
                              {analysis.flashcards.slice(Math.max(0, currentFlashcardIndex - 2), Math.min(analysis.flashcards.length, currentFlashcardIndex + 3)).map((_, i) => (
                                <div key={i} className={`h-1.5 rounded-full transition-all ${i === (currentFlashcardIndex < 2 ? currentFlashcardIndex : 2) ? 'w-6 bg-indigo-600' : 'w-1.5 bg-slate-200'}`} />
                              ))}
                            </div>
                            <button 
                              onClick={(e) => {
                                e.stopPropagation();
                                setIsFlipped(false);
                                setCurrentFlashcardIndex(prev => Math.min(analysis.flashcards.length - 1, prev + 1));
                              }}
                              disabled={currentFlashcardIndex === analysis.flashcards.length - 1}
                              className="p-3 rounded-2xl bg-white border border-slate-100 text-slate-400 hover:text-indigo-600 hover:border-indigo-100 transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                            >
                              <ChevronRight className="w-6 h-6" />
                            </button>
                          </div>
                        </div>
                      )}
                      {state === AppState.READY && activeTab === 'chat' && (
                        <div className="max-w-3xl mx-auto h-[600px] flex flex-col bg-slate-50 rounded-3xl border border-slate-100 overflow-hidden">
                          <div className="p-4 bg-white border-b border-slate-100 flex items-center justify-between">
                            <div className="flex items-center gap-3">
                              <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center text-white">
                                <Sparkles className="w-4 h-4" />
                              </div>
                              <div>
                                <h3 className="text-sm font-bold text-slate-800">AI Study Tutor</h3>
                                <p className="text-[10px] text-slate-400 font-bold uppercase">Topic: {analysis.title}</p>
                              </div>
                            </div>
                          </div>

                          <div className="flex-1 overflow-y-auto p-6 space-y-4">
                            {chatMessages.length === 0 && (
                              <div className="h-full flex flex-col items-center justify-center text-center p-12">
                                <div className="w-16 h-16 bg-white rounded-2xl flex items-center justify-center shadow-sm mb-4">
                                  <MessageSquare className="w-8 h-8 text-indigo-400" />
                                </div>
                                <h4 className="font-bold text-slate-800 mb-2">Ask me anything about the syllabus!</h4>
                                <p className="text-xs text-slate-400 leading-relaxed max-w-xs">
                                  "What are the most important sections?"<br/>
                                  "Explain the key topics simply"<br/>
                                  "Generate a practice question for me"
                                </p>
                              </div>
                            )}
                            {chatMessages.map((msg, i) => (
                              <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                                <div className={`max-w-[85%] p-4 rounded-2xl text-sm ${
                                  msg.role === 'user' 
                                    ? 'bg-indigo-600 text-white rounded-tr-none shadow-lg shadow-indigo-100' 
                                    : 'bg-white text-slate-700 border border-slate-200 rounded-tl-none shadow-sm'
                                }`}>
                                  <div className="prose prose-sm prose-slate max-w-none">
                                    <ReactMarkdown>{msg.content}</ReactMarkdown>
                                  </div>
                                </div>
                              </div>
                            ))}
                            {isChatLoading && (
                              <div className="flex justify-start">
                                <div className="bg-white text-slate-700 border border-slate-200 p-4 rounded-2xl rounded-tl-none shadow-sm flex items-center gap-2">
                                  <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                                  <span className="text-xs font-medium">Assistant is thinking...</span>
                                </div>
                              </div>
                            )}
                            <div ref={chatEndRef} />
                          </div>

                          <form onSubmit={handleSendMessage} className="p-4 bg-white border-t border-slate-100">
                            <div className="relative">
                              <input
                                type="text"
                                value={chatInput}
                                onChange={(e) => setChatInput(e.target.value)}
                                placeholder="Type your question..."
                                className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-5 py-3.5 text-sm outline-none focus:border-indigo-400 transition-all pr-12 font-medium"
                              />
                              <button 
                                type="submit"
                                disabled={!chatInput.trim() || isChatLoading}
                                className="absolute right-2 top-1.5 bottom-1.5 w-10 bg-indigo-600 text-white rounded-xl flex items-center justify-center hover:bg-indigo-700 transition-all disabled:opacity-50 disabled:hover:bg-indigo-600"
                              >
                                <Send className="w-4 h-4" />
                              </button>
                            </div>
                          </form>
                        </div>
                      )}
                      {state === AppState.READY && activeTab === 'visuals' && (
                        <div className="space-y-12 max-w-4xl mx-auto">
                          <div className="text-center">
                            <h2 className="text-2xl font-serif font-bold text-slate-900">AI Visual Aids</h2>
                            <p className="text-slate-500 text-sm">Visual representations of complex concepts from your syllabus.</p>
                          </div>

                          <div className="grid gap-12">
                            {analysis.visualAids.map((aid, i) => (
                              <div key={i} className="bg-white rounded-[2.5rem] border border-slate-100 overflow-hidden shadow-sm flex flex-col md:flex-row">
                                <div className="flex-1 p-8 md:p-12 flex flex-col justify-center">
                                  <span className="text-[10px] font-black text-indigo-500 uppercase tracking-widest mb-4">Visual Aid {i + 1}</span>
                                  <h3 className="text-2xl font-bold text-slate-800 mb-4">{aid.title}</h3>
                                  <p className="text-slate-600 leading-relaxed mb-6">{aid.description}</p>
                                  
                                  {!visualAidImages[i] && (
                                    <button 
                                      onClick={() => handleGenerateVisual(i, aid.imagePrompt)}
                                      disabled={isGeneratingImage !== null}
                                      className="inline-flex items-center gap-2 bg-indigo-600 text-white px-6 py-3 rounded-2xl text-sm font-bold hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-100 disabled:opacity-50 w-fit"
                                    >
                                      {isGeneratingImage === i ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                                      {isGeneratingImage === i ? 'Generating Visualization...' : 'Generate Visualization'}
                                    </button>
                                  )}
                                </div>
                                
                                <div className="flex-1 bg-slate-100 min-h-[350px] flex items-center justify-center relative overflow-hidden">
                                  {visualAidImages[i] ? (
                                    <div className="w-full h-full p-4 flex items-center justify-center">
                                      <img 
                                        src={visualAidImages[i]} 
                                        alt={aid.title}
                                        className="max-w-full max-h-full rounded-2xl shadow-lg object-contain"
                                        referrerPolicy="no-referrer"
                                      />
                                    </div>
                                  ) : (
                                    <div className="flex flex-col items-center gap-3 text-slate-300">
                                      <ImageIcon className="w-12 h-12" />
                                      <p className="text-xs font-bold uppercase tracking-tight text-center px-4">Image not generated yet</p>
                                    </div>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      {state === AppState.READY && activeTab === 'history' && (
                        <div className="space-y-8 max-w-3xl mx-auto">
                          <div className="space-y-2">
                            <h2 className="text-2xl font-serif font-bold text-slate-900">Your Saved Modules</h2>
                            <p className="text-slate-500 text-sm">Review your previously analyzed syllabi.</p>
                          </div>

                          <div className="grid gap-4">
                            {savedSessions.length === 0 ? (
                              <div className="py-20 text-center bg-slate-50 rounded-3xl border border-dashed border-slate-200">
                                <History className="w-12 h-12 text-slate-300 mx-auto mb-4" />
                                <p className="text-slate-500">No saved sessions yet.</p>
                              </div>
                            ) : (
                              savedSessions.map((session) => (
                                <button
                                  key={session.id}
                                  onClick={() => { setAnalysis(session); setActiveTab('study'); }}
                                  className="w-full p-6 bg-white border border-slate-100 rounded-3xl hover:border-indigo-200 hover:shadow-lg transition-all text-left flex items-center justify-between group"
                                >
                                  <div className="space-y-1">
                                    <h4 className="font-bold text-slate-800 group-hover:text-indigo-600 transition-colors">{session.title}</h4>
                                    <p className="text-xs text-slate-400 capitalize">
                                      {session.createdAt?.toDate ? session.createdAt.toDate().toLocaleDateString() : 'Just now'} • {session.keyTopics.length} Topics
                                    </p>
                                  </div>
                                  <ChevronRight className="w-5 h-5 text-slate-300 group-hover:text-indigo-600 transition-transform group-hover:translate-x-1" />
                                </button>
                              ))
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
