
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Mic, Square, Trash2, Download, FileText, AlertCircle, Music, FileJson, Clock, RefreshCw, Zap, AlignLeft } from 'lucide-react';
import { downloadTextFile, downloadAudioFile, formatDuration } from './utils/fileUtils';
import Visualizer from './components/Visualizer';
import { AudioMetadata } from './types';

const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
const MAX_RECORDING_SECONDS = 3600; // 1시간 제한 (분할 단위)

const App: React.FC = () => {
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [audioData, setAudioData] = useState<AudioMetadata | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [transcribedText, setTranscribedText] = useState<string>('');
  const [isRecognitionSupported, setIsRecognitionSupported] = useState(true);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const recognitionRef = useRef<any>(null);
  const isAutoRestartingRef = useRef<boolean>(false);
  const wakeLockRef = useRef<any>(null);
  const textEndRef = useRef<HTMLDivElement>(null);

  // 텍스트가 업데이트될 때마다 자동으로 하단 스크롤
  useEffect(() => {
    if (textEndRef.current) {
      textEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [transcribedText]);

  useEffect(() => {
    if (!SpeechRecognition) {
      setIsRecognitionSupported(false);
    }
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (recognitionRef.current) recognitionRef.current.stop();
      releaseWakeLock();
    };
  }, []);

  const requestWakeLock = async () => {
    if ('wakeLock' in navigator) {
      try {
        wakeLockRef.current = await (navigator as any).wakeLock.request('screen');
      } catch (err) {
        console.error("Wake Lock request failed:", err);
      }
    }
  };

  const releaseWakeLock = () => {
    if (wakeLockRef.current) {
      wakeLockRef.current.release();
      wakeLockRef.current = null;
    }
  };

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
      setIsRecording(false);
      releaseWakeLock();
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }
  }, [isRecording]);

  useEffect(() => {
    if (recordingTime >= MAX_RECORDING_SECONDS && isRecording) {
      isAutoRestartingRef.current = true;
      stopRecording();
    }
  }, [recordingTime, isRecording, stopRecording]);

  const getPiltongTimestamp = () => {
    const now = new Date();
    const datePart = now.getFullYear() + 
                     String(now.getMonth() + 1).padStart(2, '0') + 
                     String(now.getDate()).padStart(2, '0');
    const timePart = String(now.getHours()).padStart(2, '0') + 
                     String(now.getMinutes()).padStart(2, '0');
    return `${datePart}_${timePart}`;
  };

  const getSupportedMimeType = () => {
    const types = [
      'audio/webm;codecs=opus',
      'audio/mp4',
      'audio/ogg;codecs=opus',
      'audio/wav',
      'audio/aac'
    ];
    for (const type of types) {
      if (MediaRecorder.isTypeSupported(type)) return type;
    }
    return '';
  };

  const startRecording = async () => {
    if (!SpeechRecognition) return;

    try {
      let micStream = stream;
      if (!micStream || !micStream.active) {
        micStream = await navigator.mediaDevices.getUserMedia({ 
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          } 
        });
        setStream(micStream);
      }
      
      const mimeType = getSupportedMimeType();
      const mediaRecorder = new MediaRecorder(micStream, { mimeType });
      mediaRecorderRef.current = mediaRecorder;
      chunksRef.current = [];
      
      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      mediaRecorder.onstop = () => {
        const extension = mimeType.includes('mp4') ? 'mp4' : (mimeType.includes('webm') ? 'webm' : 'mp3');
        const blob = new Blob(chunksRef.current, { type: mimeType });
        const url = URL.createObjectURL(blob);
        
        setAudioData({ blob, url, duration: recordingTime });
        const timestamp = getPiltongTimestamp();
        
        downloadAudioFile(blob, `필통녹음_${timestamp}.${extension}`);

        if (isAutoRestartingRef.current) {
          isAutoRestartingRef.current = false;
          setTimeout(() => {
            startRecording();
          }, 200);
        } else {
          micStream?.getTracks().forEach(track => track.stop());
          setStream(null);
        }
      };

      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'ko-KR';

      recognition.onresult = (event: any) => {
        let finalTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          if (event.results[i].isFinal) {
            finalTranscript += event.results[i][0].transcript + ' ';
          }
        }
        if (finalTranscript) {
          setTranscribedText(prev => prev + finalTranscript);
        }
      };

      recognitionRef.current = recognition;
      
      mediaRecorder.start();
      recognition.start();
      await requestWakeLock();
      setIsRecording(true);
      setRecordingTime(0);
      setTranscribedText('');
      
      timerRef.current = window.setInterval(() => {
        setRecordingTime(prev => prev + 1);
      }, 1000);

    } catch (err) {
      console.error("Recording start failed:", err);
      alert("마이크 접근 권한이 필요합니다.");
      isAutoRestartingRef.current = false;
    }
  };

  const deleteRecording = () => {
    if (audioData) {
      URL.revokeObjectURL(audioData.url);
      setAudioData(null);
      setTranscribedText('');
      setRecordingTime(0);
    }
  };

  const handleConvertToTextFile = () => {
    if (transcribedText) {
      const timestamp = getPiltongTimestamp();
      downloadTextFile(transcribedText.trim(), `필통녹음_${timestamp}.txt`);
    } else {
      alert("변환된 텍스트가 없습니다.");
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center p-4 sm:p-6 md:p-8">
      <header className="w-full max-w-2xl mb-6 md:mb-10 text-center">
        <h1 className="text-3xl md:text-4xl font-extrabold text-slate-900 tracking-tight mb-2">
          필통 <span className="text-blue-600">녹음기</span>
        </h1>
        <p className="text-slate-500 font-medium text-sm md:text-base">스마트 실시간 텍스트 변환 시스템</p>
      </header>

      <main className="w-full max-w-2xl bg-white rounded-[40px] shadow-2xl shadow-slate-200/60 border border-slate-100 overflow-hidden flex flex-col">
        {/* 상단: 녹음 상태 및 제어 */}
        <div className="p-6 md:p-10 flex flex-col items-center bg-gradient-to-b from-white to-slate-50/10 border-b border-slate-50">
          {!isRecognitionSupported && (
            <div className="mb-6 w-full p-4 bg-red-50 border border-red-100 rounded-2xl flex items-center gap-3 text-red-800 text-xs md:text-sm">
              <AlertCircle className="w-5 h-5 shrink-0" />
              최신 크롬/사파리 브라우저에서 텍스트 변환이 가능합니다.
            </div>
          )}

          <div className="flex flex-col md:flex-row items-center justify-between w-full gap-8 mb-8">
            <div className="flex flex-col items-center md:items-start">
                <div className={`text-6xl md:text-7xl font-mono font-black tracking-tighter ${isRecording ? 'text-red-500' : 'text-slate-800'}`}>
                    {formatDuration(recordingTime)}
                </div>
                <div className="flex items-center gap-2 text-slate-400 text-[10px] md:text-xs font-bold uppercase tracking-widest mt-2">
                    <Clock className="w-3 h-3" />
                    <span>1시간 단위 자동 저장 모드</span>
                </div>
            </div>

            <button
              onClick={isRecording ? stopRecording : startRecording}
              className={`w-28 h-28 md:w-32 md:h-32 rounded-full flex items-center justify-center transition-all duration-500 transform active:scale-95 touch-manipulation relative ${
                isRecording 
                  ? 'bg-red-500 shadow-2xl shadow-red-200 ring-[12px] ring-red-50' 
                  : 'bg-blue-600 shadow-2xl shadow-blue-200 ring-[12px] ring-blue-50 hover:bg-blue-700'
              }`}
            >
              {isRecording ? (
                <Square className="w-10 h-10 md:w-12 md:h-12 text-white fill-current" />
              ) : (
                <Mic className="w-10 h-10 md:w-12 md:h-12 text-white" />
              )}
              {isRecording && (
                  <div className="absolute -top-1 -right-1 bg-white text-blue-600 p-1.5 rounded-full shadow-lg border-2 border-blue-50">
                      <Zap className="w-4 h-4 fill-current animate-pulse" />
                  </div>
              )}
            </button>
          </div>
          
          <div className="w-full">
            <Visualizer stream={stream} isRecording={isRecording} />
          </div>
        </div>

        {/* 중단: 실시간 텍스트 뷰어 */}
        <div className="flex-1 p-6 md:p-8 bg-slate-50/30">
            <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                    <AlignLeft className="w-4 h-4 text-blue-500" />
                    <span className="text-[11px] font-black text-slate-400 uppercase tracking-widest">Live Transcription</span>
                </div>
                {isRecording && (
                    <div className="flex items-center gap-2 bg-blue-100 px-3 py-1 rounded-full">
                        <RefreshCw className="w-3 h-3 text-blue-600 animate-spin" />
                        <span className="text-[10px] text-blue-700 font-bold uppercase">작업 중...</span>
                    </div>
                )}
            </div>

            <div className={`w-full h-48 md:h-64 overflow-y-auto p-6 bg-white rounded-3xl text-slate-700 text-sm md:text-base leading-relaxed border border-slate-100 shadow-inner transition-all duration-500 ${isRecording ? 'ring-4 ring-blue-50 border-blue-200' : ''}`}>
                {transcribedText ? (
                    <div className="whitespace-pre-wrap break-words">
                        {transcribedText}
                        <div ref={textEndRef} />
                    </div>
                ) : (
                    <div className="h-full flex flex-col items-center justify-center text-slate-300 italic">
                        <FileText className="w-12 h-12 mb-2 opacity-20" />
                        <p>{isRecording ? "음성을 감지하고 있습니다..." : "녹음을 시작하면 텍스트가 여기에 표시됩니다."}</p>
                    </div>
                )}
            </div>
        </div>

        {/* 하단: 액션 및 정보 */}
        <div className="p-6 md:p-8 border-t border-slate-100">
          {audioData && !isRecording && (
            <div className="w-full animate-in fade-in slide-in-from-bottom-2 duration-300 mb-6">
              <div className="bg-emerald-50 p-4 rounded-2xl border border-emerald-100 flex items-center justify-between shadow-sm">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-emerald-500 rounded-xl flex items-center justify-center text-white shrink-0 shadow-lg shadow-emerald-200">
                    <Music className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-emerald-900 text-xs md:text-sm truncate">MP3 파일이 저장되었습니다</p>
                    <p className="text-[10px] font-black text-emerald-600 uppercase tracking-widest">{formatDuration(audioData.duration)}</p>
                  </div>
                </div>
                <button 
                  onClick={deleteRecording}
                  className="p-2 text-emerald-300 hover:text-red-500 transition-colors"
                >
                  <Trash2 className="w-5 h-5" />
                </button>
              </div>
            </div>
          )}

          <button
            onClick={handleConvertToTextFile}
            disabled={!transcribedText || isRecording}
            className={`w-full py-5 md:py-6 rounded-3xl font-black flex items-center justify-center gap-3 transition-all text-lg md:text-xl shadow-2xl relative overflow-hidden group touch-manipulation ${
              !transcribedText || isRecording
                ? 'bg-slate-100 text-slate-300 cursor-not-allowed shadow-none'
                : 'bg-amber-500 text-white hover:bg-amber-600 shadow-amber-200 active:scale-95'
            }`}
          >
            <div className="absolute inset-0 bg-white/10 group-hover:translate-x-full transition-transform duration-1000 -translate-x-full skew-x-12"></div>
            <FileJson className="w-6 h-6 md:w-7 md:h-7" />
            전체 텍스트 저장하기
          </button>
          
          <div className="mt-6 text-center">
            <p className="text-[10px] md:text-[11px] text-slate-300 font-bold uppercase tracking-wider leading-relaxed">
                필통녹음기: 1시간마다 MP3 자동 저장 & 실시간 텍스트 변환 전문 도구
            </p>
          </div>
        </div>
      </main>

      <footer className="mt-10 text-slate-400 text-[10px] font-bold uppercase tracking-[0.3em] text-center">
        Piltong Pro Universal Capture • Local Native Engine
      </footer>
    </div>
  );
};

export default App;
