import LLMTestResult from './LLMTestResult';

// The save/clear status line plus the connection-test result panel.
export default function LLMStatusMessages({ message, testResult }) {
  return (
    <>
      {message && (
        <div className={`mt-3 text-sm ${message.kind === 'ok' ? 'text-success' : 'text-danger'}`}>
          {message.text}
        </div>
      )}
      {testResult && <LLMTestResult result={testResult} />}
    </>
  );
}
