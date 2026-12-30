(function(){

window.PlanningModule = {

  _getState(){

    return window.ShiftControlState?.get?.() || null;

  },

  getAll(){

    if(!window.ShiftControlState){
      console.warn("[Planning] State Manager no disponible");
      return [];
    }

    const state = this._getState();

    return state?.plans || [];

  },


  find(employeeId,date){

    return this.getAll().find(
      plan =>
        plan.employeeId===employeeId &&
        plan.date===date
    ) || null;

  },


  create(data){

    const state = this._getState();

    if(!state.plans){
      state.plans=[];
    }


    const existing=this.find(
      data.employeeId,
      data.date
    );


    if(existing){

      // turno corto del planificador de rol: si cambia el código a mano, el horario corto ya no vale
      if(existing.horario&&data.code&&data.code!==existing.code&&!('horario' in data))delete existing.horario;
      Object.assign(existing,data);

    }else{

      state.plans.push({
        id: data.id || crypto.randomUUID(),
        ...data
      });

    }


    if(window.ShiftControlState?.save){
      window.ShiftControlState.save();
    }


    return this.find(
      data.employeeId,
      data.date
    );

  },


  // Escritura en lote con un solo guardado (Importar rol escribe miles de días).
  // Misma regla que create(): si ya hay un turno ese día para ese trabajador, se actualiza.
  upsertMany(list,options={}){

    const state = this._getState();

    if(!state.plans){
      state.plans=[];
    }

    const index=new Map(
      state.plans.map(plan=>[plan.employeeId+'|'+plan.date,plan])
    );

    let created=0,updated=0;

    (list||[]).forEach(data=>{

      const key=data.employeeId+'|'+data.date;
      const existing=index.get(key);

      if(existing){

        // turno corto del planificador de rol: si cambia el código a mano, el horario corto ya no vale
        if(existing.horario&&data.code&&data.code!==existing.code&&!('horario' in data))delete existing.horario;
        Object.assign(existing,data);
        updated++;

      }else{

        const plan={
          id: data.id || crypto.randomUUID(),
          ...data
        };

        state.plans.push(plan);
        index.set(key,plan);
        created++;

      }

    });


    if(options.save!==false && window.ShiftControlState?.save){
      window.ShiftControlState.save();
    }

    return {created,updated};

  },


  remove(id){

    const state = this._getState();

    state.plans =
      state.plans.filter(
        plan=>plan.id!==id
      );


    if(window.ShiftControlState?.save){
      window.ShiftControlState.save();
    }

    return true;

  },


  clearEmployee(employeeId,date){

    const state = this._getState();

    state.plans =
      state.plans.filter(
        plan =>
          !(plan.employeeId===employeeId && plan.date===date)
      );


    if(window.ShiftControlState?.save){
      window.ShiftControlState.save();
    }

  },


  removeEmployeePlans(employeeId){

    const state = this._getState();

    state.plans =
      state.plans.filter(
        plan=>plan.employeeId!==employeeId
      );


    if(window.ShiftControlState?.save){
      window.ShiftControlState.save();
    }

  }


};


console.log("[ShiftControl V31] Planning module loaded");


})();
