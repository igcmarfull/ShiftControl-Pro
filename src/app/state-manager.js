(function(){

// Muchas pantallas de index.html arman HTML con los textos del estado sin
// escaparlos, y el estado puede llegar del servidor con datos escritos por
// otra cuenta. Antes de usarlo se cambian por equivalentes tipográficos los
// caracteres que permiten inyectar HTML o salir de un atributo o de un
// argumento de onclick: < > " ' y las entidades (&quot;, &#39;...).
const UNSAFE_TEXT = /[<>"']|&(?=#?[a-z0-9]+;)/i;
const SAFE_CHAR = { '<':'‹', '>':'›', '"':'”', "'":'’', '&':'＆' };

function sanitizeText(value){
  return UNSAFE_TEXT.test(value)
    ? value.replace(/[<>"']|&(?=#?[a-z0-9]+;)/gi, char => SAFE_CHAR[char])
    : value;
}

function sanitizeState(node){
  if(!node || typeof node !== 'object')return;
  const stack = [node];
  while(stack.length){
    const current = stack.pop();
    for(const key of Object.keys(current)){
      const value = current[key];
      if(typeof value === 'string'){
        if(UNSAFE_TEXT.test(value))current[key] = sanitizeText(value);
      }else if(value && typeof value === 'object'){
        stack.push(value);
      }
    }
  }
}

// Un estado que no es un objeto (texto, lista, número) o al que le faltan
// las colecciones básicas dejaba la app sin abrir. Lo que no es objeto se
// ignora y a un objeto se le completan las colecciones que faltan.
const LIST_KEYS = ['employees','plans','executions','additional','holidays','absences','closedMonths','audit'];

function isPlainObject(value){
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function completeState(node){
  LIST_KEYS.forEach(key => {
    if(!Array.isArray(node[key]))node[key] = [];
  });
  if(!isPlainObject(node.settings))node.settings = {};
  return node;
}

window.ShiftControlState = {

  data:null,

  replace(nextState){

    if(!isPlainObject(nextState)){
      console.warn('[ShiftControl] Se ignoró un estado con formato no válido.');
      if(isPlainObject(this.data))return this.data;
      nextState = {};
    }

    completeState(nextState);

    sanitizeState(nextState);

    state = nextState;

    window.state = nextState;

    this.data = nextState;

    return nextState;

  },

  initialize(defaultState){

    const currentState = this.replace(defaultState);

    console.log(
      "[ShiftControl V31] State Manager inicializado"
    );

    return currentState;

  },

  get(){

    return this.data;

  },

  set(data){

    return this.replace(data);

  },


  save(){

    if(typeof window.save === "function"){

      window.save();

      console.log(
        "[ShiftControl V31] Estado guardado"
      );

    }

  },

  syncLegacyState(){

    if(this.data){

      this.replace(this.data);

      console.log(
        "[ShiftControl V31] Estado nuevo sincronizado al legacy"
      );

    }else if(window.state){

      this.replace(window.state);

      console.log(
        "[ShiftControl V31] Estado antiguo conectado"
      );

    }

    return this.data;

  }

};

})();
