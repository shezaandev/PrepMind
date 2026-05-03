# PrepMind - AI Syllabus Mastery

This is a full-stack AI-powered study application that helps you master your syllabus using Gemini Flash 2.0.

## How to Run Locally in VS Code

### 1. Prerequisites
- **Node.js**: Install Node.js (v18 or higher) from [nodejs.org](https://nodejs.org/).
- **VS Code**: Install [Visual Studio Code](https://code.visualstudio.com/).

### 2. Download the Project
- In the AI Studio interface, go to the top-right menu (usually under your project name or a gear icon).
- Select **"Download as ZIP"**.
- Extract the ZIP file to a folder on your computer.

### 3. Setup in VS Code
- Open VS Code.
- Go to `File > Open Folder...` and select the extracted project folder.

### 4. Install Dependencies
- Open the integrated terminal in VS Code (Press `` Ctrl + ` `` or go to `Terminal > New Terminal`).
- Run the following command:
  ```bash
  npm install
  ```

### 5. Configure Environment Variables
- Create a new file named `.env.local` in the root of the project.
- You will need a Gemini API Key. Get one at [ai.google.dev](https://ai.google.dev/).
- Add the following line to your `.env.local` file:
  ```env
  VITE_GEMINI_API_KEY=your_gemini_api_key_here
  ```
- *Note*: If you are using Firebase features, ensure your `firebase-applet-config.json` is correctly populated with your Firebase project details.

### 6. Start the Development Server
- In the terminal, run:
  ```bash
  npm run dev
  ```
- The app will usually be available at `http://localhost:3000` (or `http://localhost:5173`). Open this URL in your browser.

## Troubleshooting
- **GitHub Sync Error**: If you see "Failed to load file differences" when trying to sync with GitHub, it is a known platform limitation for large projects. Using the **"Download as ZIP"** method is the recommended alternative.
- **Login Issues**: Ensure you have configured Google Auth in your Firebase Console if you are running a completely custom Firebase instance.
- **Service Busy**: If Gemini returns a `RESOURCE_EXHAUSTED` error, simply wait a few minutes and try again.

---
Built with Google AI Studio and Gemini.
