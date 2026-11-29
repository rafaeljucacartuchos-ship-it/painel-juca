/* Portuguese questions and spoken answers for the signed-in agenda. */
(function(root){
  const agenda=root.Agenda;
  const normalize=value=>String(value).toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const dateLabel=value=>new Intl.DateTimeFormat('pt-BR',{
    timeZone:agenda.zone,day:'numeric',month:'long'
  }).format(new Date(value+'T12:00:00-04:00'));
  const money=value=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(value);
  const hasTime=record=>/^[0-9]{2}:[0-9]{2}$/.test(agenda.time(record));
  const balance=record=>['boleto','fatura'].includes(record.kind);
  const scope=record=>record.scope==='pessoal'?'Pessoal':'JUCA';

  function describe(record, target, includeNext=false){
    const parts=[scope(record),record.title];
    const date=agenda.day(record);
    if(date && record.metadata?.recurrence!=='diária' &&
      !(agenda.monthly(record)&&agenda.occurs(record,target))) parts.push('data '+dateLabel(date));
    if(hasTime(record)) parts.push('às '+agenda.time(record));
    else if(record.kind==='compromisso') parts.push('horário a confirmar');
    if(balance(record)){
      if(record.amount!=null&&record.amount!==''&&Number.isFinite(Number(record.amount))) parts.push(money(Number(record.amount)));
      parts.push('pagamento a confirmar');
    }else if(record.status==='a_confirmar'||record.status==='aguardando_conferencia'){
      parts.push('situação a confirmar');
    }
    if(includeNext){
      if(record.responsible&&!/^a confirmar$/i.test(record.responsible)) parts.push('responsável: '+record.responsible);
      if(record.next_step&&!/^a confirmar$/i.test(record.next_step)) parts.push('próximo passo: '+record.next_step);
      else if(balance(record)) parts.push('conferir a baixa antes de pagar');
    }
    return parts.join(', ');
  }

  function narrate(record, target, today, tomorrow){
    const title=record.title;
    const date=agenda.monthly(record)&&agenda.occurs(record,target)?target:agenda.day(record);
    const relativeDate=date&&(date===today?'hoje':date===tomorrow?'amanhã':dateLabel(date));
    if(balance(record)){
      const amount=record.amount!=null&&record.amount!==''&&Number.isFinite(Number(record.amount))
        ? ' O valor é '+money(Number(record.amount))+'.' : '';
      const limit=date ? (date<today?' venceu em ':date===today||date===tomorrow?' vence ':' vence em ') + relativeDate + '.' : ' está sem data de vencimento.';
      return title+limit+amount+' O pagamento ainda precisa ser confirmado.';
    }
    const area=record.scope==='pessoal'?'na agenda pessoal':'na agenda da JUCA';
    if(date&&date<today&&record.metadata?.recurrence!=='diária')return title+'. A data era '+dateLabel(date)+'.';
    if(record.kind==='compromisso'){
      const whenDate=date&&date!==target?' em '+dateLabel(date):'';
      const status=['a_confirmar','aguardando_conferencia'].includes(record.status)?' O compromisso ainda precisa ser confirmado.':'';
      if(!hasTime(record))return 'Você tem '+title+' '+area+whenDate+', com horário a confirmar.'+status;
      const [hours,minutes]=agenda.time(record).split(':').map(Number);
      const at=hours===1?'À 1 hora':'Às '+hours+' horas';
      const when=minutes?at+' e '+minutes+(minutes===1?' minuto':' minutos'):at;
      return when+whenDate+', você tem '+title+' '+area+'.'+status;
    }
    const task='Na lista '+(record.scope==='pessoal'?'pessoal':'da JUCA')+', falta '+title.charAt(0).toLocaleLowerCase('pt-BR')+title.slice(1)+'.';
    return date>target&&record.metadata?.recurrence!=='diária'?task+' O prazo é '+dateLabel(date)+'.':task;
  }

  function reply(records, question, now=new Date(), previous=null){
    const words=normalize(question);
    const today=agenda.dateKey(now);
    const nextDay=new Date(today+'T12:00:00-04:00');
    nextDay.setUTCDate(nextDay.getUTCDate()+1);
    const tomorrow=agenda.dateKey(nextDay);
    const target=/\bamanha\b/.test(words)?tomorrow:today;
    const dayName=target===today?'hoje':'amanhã';
    const horizon=new Date(target+'T12:00:00-04:00');
    horizon.setUTCDate(horizon.getUTCDate()+7);
    const end=agenda.dateKey(horizon);
    const open=records.filter(x=>!agenda.closed(x)&&!['pago','cancelado'].includes(x.status)).sort(agenda.sort);
    const occurs=x=>agenda.occurs(x,target);
    const late=x=>x.metadata?.recurrence!=='diária'&&!!agenda.day(x)&&agenda.day(x)<today;
    const duringDay=open.filter(occurs).sort((a,b)=>(hasTime(a)?agenda.time(a):'24:00').localeCompare(hasTime(b)?agenda.time(b):'24:00')||agenda.sort(a,b));
    const bills=open.filter(balance);
    const overdue=open.filter(late);
    const nearBills=bills.filter(x=>late(x)||occurs(x)||(!agenda.day(x))||(agenda.day(x)>target&&agenda.day(x)<=end));
    const appointments=duringDay.filter(x=>x.kind==='compromisso');
    const tasks=duringDay.filter(x=>x.kind!=='compromisso'&&!balance(x));
    const noDate=open.filter(x=>!agenda.day(x)&&!agenda.routine(x)&&!balance(x));
    const matchTitle=words.length>=4&&open.find(x=>normalize(x.title).length>=4&&words.includes(normalize(x.title)));
    const conflict=agenda.conflicts(appointments,target);
    const lines=[];
    const speech=[];
    let selected=null;

    function say(line){
      lines.push(line);
      speech.push(line);
    }

    function add(label, items, empty, limit=Infinity, module=label){
      if(!items.length){if(empty)say(empty);return;}
      lines.push(label+' ('+items.length+').');
      const visible=items.slice(0,limit);
      let paragraph=module+'.';
      for(const item of visible){
        lines.push(describe(item,target)+'.');
        const sentence=narrate(item,target,today,tomorrow);
        if(paragraph.length+sentence.length>300){
          speech.push(paragraph);
          paragraph=sentence;
        }else{
          paragraph+=' '+sentence;
        }
      }
      speech.push(paragraph);
      if(items.length>limit){
        say('Há mais '+(items.length-limit)+' nessa lista.');
      }
    }

    if(matchTitle){
      selected=matchTitle;
      say(describe(selected,target,true)+'.');
    }else if(previous&&/^(e )?(quanto|qual (e )?o valor|quem|como|qual o prazo|quando|proximo passo|me diga mais)\b/.test(words)){
      selected=open.find(x=>x.id===previous);
      say(selected?describe(selected,target,true)+'.':'Esse registro não está mais entre as pendências.');
    }else if(/prioridade|urgente|primeiro|por onde|comec/.test(words)){
      selected=overdue.find(balance)||overdue[0]||duringDay[0]||nearBills[0]||noDate[0]||null;
      say(selected?'Minha sugestão para começar: '+describe(selected,target,true)+'.':'Nenhuma prioridade encontrada para este dia.');
    }else if(/boleto|fatura|conta(s)? a pagar|pagamento|pagar|financeiro/.test(words)){
      add('Boletos e faturas a conferir',/atrasad|vencid/.test(words)?bills.filter(late):/hoje|amanha/.test(words)?bills.filter(occurs):bills,'Nenhum boleto ou fatura encontrado para essa consulta.');
    }else if(/atrasad|vencid/.test(words)){
      add('Pendências em atraso',overdue,'Nenhuma pendência em atraso no painel.');
    }else if(/compromisso|reuniao|atendimento|visita/.test(words)&&!/resumo/.test(words)){
      add('Compromissos de '+dayName,appointments,'Nenhum compromisso marcado para '+dayName+'.');
      if(conflict.length) say('Horários em conflito: '+conflict.map(([time])=>time).join(', ')+'.');
    }else if(/penden|tarefa|resolver|fazer/.test(words)&&!/resumo|agenda/.test(words)){
      add('Tarefas e pendências',/hoje|amanha/.test(words)?tasks:open.filter(x=>x.kind!=='compromisso'&&!balance(x)&&(occurs(x)||x.metadata?.recurrence!=='diária')),'Nenhuma tarefa encontrada para essa consulta.');
    }else if(/bom dia|boa tarde|boa noite|resumo|agenda|como (esta|ta) o dia|^(hoje|amanha)[?!. ]*$/.test(words)){
      say('Aqui está sua agenda de '+dayName+', '+dateLabel(target)+'.');
      add('Compromissos',appointments,'Nenhum compromisso marcado.',4);
      if(conflict.length) say('Horários em conflito: '+conflict.map(([time])=>time).join(', ')+'.');
      add('Tarefas do dia',tasks,'',3,'Tarefas');
      add('Pendências em atraso',overdue.filter(x=>!balance(x)),'',3);
      add('Boletos vencidos, próximos ou sem prazo',nearBills,'',3,'Financeiro');
      add('Outras pendências sem data',noDate.filter(x=>!occurs(x)),'',2,'Pendências sem data marcada');
      const future=open.filter(x=>!balance(x)&&x.metadata?.recurrence!=='diária'&&agenda.day(x)>target&&agenda.day(x)<=end);
      add('Próximos sete dias',future,'',2);
    }else{
      say('Posso consultar esta agenda. Pergunte pelo resumo do dia, compromissos de amanhã, atrasos, boletos ou o que resolver primeiro.');
    }
    return {lines,speech,selected:selected?.id??null};
  }

  function bind(readAgenda){
    const byId=id=>document.getElementById(id);
    const dialog=byId('agendaVoice');
    const input=byId('voice-question');
    const output=byId('voice-answer');
    const status=byId('voice-status');
    const mic=byId('voice-mic');
    const replay=byId('voice-replay');
    const stop=byId('voice-stop');
    const Recognition=root.SpeechRecognition||root.webkitSpeechRecognition;
    const synth=root.speechSynthesis;
    let capture=null;
    let lastAnswer=[];
    let lastRecord=null;
    let speechRun=0;

    function stopSpeaking(){
      speechRun++;
      synth?.cancel();
      stop.disabled=true;
    }

    function speak(lines){
      stopSpeaking();
      if(!synth||!root.SpeechSynthesisUtterance){
        status.textContent='Narração indisponível neste navegador. A resposta está logo abaixo.';
        return;
      }
      const run=speechRun;
      const voices=synth.getVoices();
      const voice=voices.find(v=>v.lang.toLowerCase()==='pt-br');
      function speakLine(index){
        if(run!==speechRun||!dialog.open)return;
        if(index>=lines.length){stop.disabled=true;return;}
        const utterance=new root.SpeechSynthesisUtterance(lines[index]);
        utterance.lang='pt-BR';
        utterance.rate=0.94;
        if(voice)utterance.voice=voice;
        utterance.onend=()=>speakLine(index+1);
        utterance.onerror=()=>{
          if(run!==speechRun)return;
          stop.disabled=true;
          status.textContent='A narração foi interrompida. Você pode ouvir novamente ou ler a resposta.';
        };
        synth.speak(utterance);
      }
      stop.disabled=false;
      speakLine(0);
    }

    function send(question){
      if(!question.trim()||!dialog.open)return;
      const data=readAgenda();
      if(!data)return;
      if(!data.ready){
        status.textContent=data.unavailable
          ?'Não foi possível carregar a agenda. Confira a conexão e atualize o painel.'
          :'A agenda ainda está carregando. Tente novamente em instantes.';
        return;
      }
      const answer=reply(data.records,question,new Date(),lastRecord);
      lastRecord=answer.selected;
      const notice=data.stale?['Dados da última atualização disponível.']:[];
      lastAnswer=[...notice,...answer.speech];
      output.replaceChildren(...[...notice,...answer.lines].map(line=>{
        const p=document.createElement('p');
        p.textContent=line;
        return p;
      }));
      status.textContent='';
      replay.disabled=false;
      speak(lastAnswer);
    }

    function reset(){
      const current=capture;
      capture=null;
      current?.abort();
      mic.disabled=!Recognition;
      stopSpeaking();
      lastAnswer=[];
      lastRecord=null;
      input.value='';
      output.replaceChildren();
      status.textContent='';
      replay.disabled=true;
      if(dialog.open)dialog.close();
    }

    byId('voice-open').onclick=()=>{
      if(!readAgenda()||dialog.open)return;
      status.textContent=Recognition?'Toque no microfone ou digite sua pergunta.':'Microfone indisponível neste navegador. Digite para ouvir o resumo.';
      dialog.showModal();
    };
    byId('voice-close').onclick=reset;
    dialog.addEventListener('close',reset);
    byId('voice-summary').onclick=()=>{input.value='Bom dia';send(input.value);};
    byId('voice-form').onsubmit=event=>{event.preventDefault();send(input.value);};
    replay.onclick=()=>{if(readAgenda()&&lastAnswer.length)speak(lastAnswer);};
    stop.onclick=stopSpeaking;
    mic.disabled=!Recognition;
    mic.onclick=()=>{
      if(!Recognition||capture||!readAgenda())return;
      stopSpeaking();
      const recognition=new Recognition();
      capture=recognition;
      recognition.lang='pt-BR';
      recognition.interimResults=false;
      let transcript='';
      recognition.onresult=event=>{
        if(capture!==recognition||!dialog.open)return;
        transcript=event.results[0][0].transcript;
      };
      recognition.onerror=()=>{
        if(capture!==recognition)return;
        status.textContent='Não consegui ouvir. Confira a permissão do microfone ou digite sua pergunta.';
      };
      recognition.onend=()=>{
        if(capture!==recognition)return;
        capture=null;
        mic.disabled=false;
        if(transcript){input.value=transcript;send(transcript);}
        else if(status.textContent==='Ouvindo…') status.textContent='Toque no microfone para tentar novamente.';
      };
      try{
        recognition.start();
        mic.disabled=true;
        status.textContent='Ouvindo…';
      }catch{
        capture=null;
        mic.disabled=false;
        status.textContent='Não foi possível abrir o microfone. Digite sua pergunta.';
      }
    };
    return {reset};
  }
  root.AgendaVoice={reply,bind};
})(globalThis);
