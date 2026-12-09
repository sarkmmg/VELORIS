// Hands-Free Voice Assistant (ka-GE / en-US)
window.VelorisVoice = (function () {
  function start(onTranscript) {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      if (window.VelorisUI) window.VelorisUI.toast('🎙️ ხმოვანი ამოცნობა ამ ბრაუზერში მიუწვდომელია');
      return;
    }
    var rec = new SR();
    rec.lang = 'ka-GE';
    rec.onresult = function (e) {
      var text = e.results[0][0].transcript;
      if (onTranscript) onTranscript(text);
    };
    rec.start();
    if (window.VelorisUI) window.VelorisUI.toast('🎙️ გისმენთ... თქვით ბრძანება');
  }
  return { start: start };
})();