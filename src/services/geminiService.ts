import { GoogleGenAI, Type } from "@google/genai";
import { SyllabusAnalysis } from "../types";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const syllabusAnalysisSchema = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING, description: "Professional title for this study session" },
    summary: { type: Type.STRING, description: "Brief summary of the syllabus" },
    keyTopics: { 
      type: Type.ARRAY, 
      items: { type: Type.STRING },
      description: "List of key modules or chapters found"
    },
    qaPairs: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          question: { type: Type.STRING },
          answer: { type: Type.STRING, description: "Detailed comprehensive answer" }
        },
        required: ["question", "answer"]
      }
    },
    quiz: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          question: { type: Type.STRING },
          options: { 
            type: Type.ARRAY, 
            items: { type: Type.STRING },
            description: "Exactly 4 options"
          },
          correctAnswer: { type: Type.STRING, description: "The exact string of the correct option" },
          explanation: { type: Type.STRING }
        },
        required: ["question", "options", "correctAnswer", "explanation"]
      }
    },
    flashcards: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          front: { type: Type.STRING, description: "Key concept or term" },
          back: { type: Type.STRING, description: "Detailed explanation or definition" }
        },
        required: ["front", "back"]
      }
    },
    visualAids: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          description: { type: Type.STRING },
          imagePrompt: { type: Type.STRING, description: "A detailed descriptive prompt for an AI image generator to visualize this concept" }
        },
        required: ["title", "description", "imagePrompt"]
      }
    }
  },
  required: ["title", "summary", "keyTopics", "qaPairs", "quiz", "flashcards", "visualAids"]
};

export async function analyzeSyllabus(text: string, language: 'english' | 'hinglish' = 'english'): Promise<SyllabusAnalysis> {
  const languageInstruction = language === 'hinglish' 
    ? "Write the key topics, Q&A answers, and quiz explanations in Hinglish (a natural mix of Hindi and English using the Roman alphabet/English script). Use English for technical terms but explain them in a conversational Hindi-English style."
    : "Write all content in professional academic English.";

  const systemInstruction = `
    You are an expert academic tutor and exam preparation assistant.
    Analyze the provided syllabus text and generate:
    ${languageInstruction}
    1. A professional title and summary.
    2. A list of key topics.
    3. Comprehensive Q&A (at least 5-10 detailed pairs covering all major areas).
    4. An MCQ quiz (at least 5-10 challenging questions) with 4 options per question.
    5. A set of study flashcards (at least 10-15) for key terms and definitions.
    6. A list of 3-5 visual aid concepts (title, short description, and an image generation prompt) to help visualize the most complex concepts.
    Ensure the content is high-quality and directly relevant to the syllabus provided.
    Output MUST be in valid JSON conforming to the schema.
  `;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: text,
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        responseSchema: syllabusAnalysisSchema,
      }
    });

    if (!response.text) {
      throw new Error("No response from Gemini");
    }

    return JSON.parse(response.text) as SyllabusAnalysis;
  } catch (error) {
    console.error("Gemini Analysis Error:", error);
    throw error;
  }
}

export async function chatWithSyllabus(message: string, history: {role: 'user' | 'model', parts: {text: string}[]}[], syllabusContext: string): Promise<string> {
  const systemPrompt = `
    You are a helpful AI Study Tutor assistant. You are helping a student study based on their uploaded syllabus.
    Context from the syllabus:
    ${syllabusContext}
    
    Answer the student's questions accurately based on this context. Be encouraging and clear.
  `;

  try {
    const chat = ai.chats.create({
      model: "gemini-3-flash-preview",
      config: {
        systemInstruction: systemPrompt,
      },
      history
    });

    const result = await chat.sendMessage({ message });
    return result.text || "I'm sorry, I couldn't generate a response.";
  } catch (error) {
    console.error("Chat Error:", error);
    throw error;
  }
}

export async function generateVisualAidImage(prompt: string): Promise<string> {
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash-image',
      contents: {
        parts: [
          {
            text: `Create a professional academic illustration or diagram for a study guide: ${prompt}. Clean, educational, high-quality, sharp details, academic style.`,
          },
        ],
      },
      config: {
        imageConfig: {
          aspectRatio: "16:9",
        },
      },
    });

    const candidates = response.candidates;
    if (!candidates || candidates.length === 0) {
      throw new Error("No candidates returned from AI model");
    }

    for (const part of candidates[0].content.parts) {
      if (part.inlineData) {
        return `data:image/png;base64,${part.inlineData.data}`;
      }
    }
    throw new Error("No image data found in response parts");
  } catch (error) {
    console.error("Image Generation Error Details:", error);
    if (error && typeof error === 'object' && 'error' in error) {
      const err = error as { error: { message?: string } };
      if (err.error.message?.includes('RESOURCE_EXHAUSTED')) {
        throw new Error("The image generation service is currently busy. Please try again in a few minutes.");
      }
    }
    throw error;
  }
}
