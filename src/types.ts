/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface QAPair {
  question: string;
  answer: string;
}

export interface MCQ {
  question: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
}

export interface Flashcard {
  front: string;
  back: string;
}

export interface VisualAid {
  title: string;
  description: string;
  imagePrompt: string;
}

export interface ChatMessage {
  role: 'user' | 'ai';
  content: string;
}

export interface SyllabusAnalysis {
  title: string;
  summary: string;
  keyTopics: string[];
  qaPairs: QAPair[];
  quiz: MCQ[];
  flashcards: Flashcard[];
  visualAids: VisualAid[];
}

export enum AppState {
  IDLE = 'IDLE',
  EXTRACTING = 'EXTRACTING',
  ANALYZING = 'ANALYZING',
  READY = 'READY',
  QUIZ = 'QUIZ',
}
