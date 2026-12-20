/* Textos de prueba para fuel-report-calc: dos informes del controlador (como los entrega pdf.js,
   sin el nombre de la estación y con solo el comienzo del detalle por forma de pago) y una guía de
   despacho de demostración. Entre los dos informes falta el del 18-12, en que llegó un camión de 15.003 L. */
(function(root){
const F={
report17:`Usuario: OPERADOR (es)   Estación: 0001 ESTACION DEMO(en) Número: 100000
Rel-5.19.1   Configuración   Operaciones   Gestión de Tanques Reportes   Seguridad
Versión para Imprimir
Opciones de Reporte
Datos del Período   Ventas por Tipo
Ventas de pago
Tipo de Período   Turno
Ventas por producto
Identificación   7731   Ventas de Bomba
Fecha de inicio   16/12/2026 23:02   Ventas por grupo de bomba
Totalizadores
Fecha de Fin   17/12/2026 23:03
Reconciliación de Combustible
Nro de transacción inicial 1665544   Ventas Sin Control por Surtidor
Nro de transacción Final 1666456   Pruebas de Surtidor
Informe de Stock Por Tanque
Nro de Período relativo   1
Descargas de Combustible
Cantidad de Transacciones 913
Informe de Stock Por Producto
Informe de ventas por venta y pago
Ver detalle de transacciones   Ventas por PPU
Definir como estándar Cargar
Ventas por Tipo
Tipo de Venta   Volumen Total   Monto Total
Ventas   15.546,473 Ltr   $ 24.140.591
Total   15.546,473 Ltr   $ 24.140.591
Ventas por Pago
Tipo de Pago   Volumen Total   Monto Total
AramcoApp   439,353 Ltr   $ 685.973
Efectivo   4.595,651 Ltr   $ 7.160.719
FLEET   0,000 Ltr   $ 0
Flota   2.774,066 Ltr   $ 4.216.577
KLAP   348,195 Ltr   $ 546.994
Maestro (Mastercard debit)   945,539 Ltr   $ 1.473.827
Master Card   474,916 Ltr   $ 752.558
PDV   0,000 Ltr   $ 0
Visa   182,607 Ltr   $ 283.733
Visa Electron   5.786,146 Ltr   $ 9.020.210
Total   15.546,473 Ltr   $ 24.140.591
Ventas por producto puro
Producto   Surtidor   Tipo de Venta   Volumen
DIESEL B
3   Ventas   1.897,138 Ltr
4   Ventas   2.072,110 Ltr
5   Ventas   1.424,310 Ltr
6   Ventas   2.381,798 Ltr
7.775,356 Ltr
GAS93
1   Ventas   0,000 Ltr
2   Ventas   92,636 Ltr
3   Ventas   1.004,959 Ltr
4   Ventas   1.562,687 Ltr
5   Ventas   1.395,143 Ltr
6   Ventas   1.398,543 Ltr
5.453,968 Ltr
GAS97
3   Ventas   70,809 Ltr
4   Ventas   114,463 Ltr
5   Ventas   119,372 Ltr
6   Ventas   62,159 Ltr
366,803 Ltr
KEROSENE
7   Ventas   3,333 Ltr
8   Ventas   8,000 Ltr
11,333 Ltr
Ventas
Combustible   Volumen   Monto
DIESEL B   7.775,356 Ltr   $ 11.810.534
GAS93   5.453,968 Ltr   $ 8.590.630
GAS95B   1.939,013 Ltr   $ 3.120.136
GAS97   366,803 Ltr   $ 602.291
KEROSENE   11,333 Ltr   $ 17.000
Total   $ 24.140.591
Totalizador de Vol Final
Surtidor   Manguera   Volumen Inicial   Volumen Final   Ventas
1   1-GAS93   495,080 Ltr   495,080 Ltr   0,000 Ltr
1   2-GAS95B   197,260 Ltr   197,260 Ltr   0,000 Ltr
1   3-GAS97   518,280 Ltr   518,280 Ltr   0,000 Ltr
1   4-DIESEL B   488,410 Ltr   488,410 Ltr   0,000 Ltr
2   1-GAS93   540,340 Ltr   632,970 Ltr   92,630 Ltr
2   2-GAS95B   320,210 Ltr   320,210 Ltr   0,000 Ltr
2   3-GAS97   572,670 Ltr   572,670 Ltr   0,000 Ltr
2   4-DIESEL B   513,440 Ltr   513,440 Ltr   0,000 Ltr
3   1-GAS93   692.498,620 Ltr   693.503,580 Ltr   1.004,960 Ltr
3   2-GAS95B   939.345,150 Ltr   939.569,370 Ltr   224,220 Ltr
3   3-GAS97   191.248,810 Ltr   191.319,620 Ltr   70,810 Ltr
3   4-DIESEL B   719.419,110 Ltr   721.316,250 Ltr   1.897,140 Ltr
4   1-GAS93   304.238,980 Ltr   305.801,660 Ltr   1.562,680 Ltr
4   2-GAS95B   300.616,680 Ltr   301.058,160 Ltr   441,480 Ltr
4   3-GAS97   243.868,410 Ltr   243.982,870 Ltr   114,460 Ltr
4   4-DIESEL B   444.357,460 Ltr   446.429,570 Ltr   2.072,110 Ltr
5   1-GAS93   740.280,460 Ltr   741.675,600 Ltr   1.395,140 Ltr
5   2-GAS95B   401.023,200 Ltr   401.637,540 Ltr   614,340 Ltr
5   3-GAS97   242.699,340 Ltr   242.818,710 Ltr   119,370 Ltr
5   4-DIESEL B   319.959,100 Ltr   321.383,410 Ltr   1.424,310 Ltr
6   1-GAS93   787.931,620 Ltr   789.330,160 Ltr   1.398,540 Ltr
6   2-GAS95B   350.315,660 Ltr   350.974,630 Ltr   658,970 Ltr
6   3-GAS97   245.362,010 Ltr   245.424,170 Ltr   62,160 Ltr
6   4-DIESEL B   898.852,930 Ltr   901.234,730 Ltr   2.381,800 Ltr
7   1-KEROSENE   520.900,380 Ltr   520.903,720 Ltr   3,340 Ltr
8   1-KEROSENE   537.251,820 Ltr   537.259,820 Ltr   8,000 Ltr
Total   15.546,460 Ltr
Reconciliación de Combustible - Por Tanque
Tanque   Stock Inicial Altura Agua Inicial Temp. Inicial Descargas Stock Final Altura Final Agua Temp. Final Ventas según Stock Ventas por Surtidor Ventas sin pru
1 (GAS93) 24.384,820 Ltr   0,000 MM   23,992 C 0,000 Ltr 17.960,738 Ltr   0,000 MM   23,415 C 6.424,082 Ltr   6.423,468 Ltr   6.4
2 (GAS97) 20.994,869 Ltr   0,000 MM   22,341 C 0,000 Ltr 19.665,820 Ltr   0,000 MM   22,624 C 1.329,049 Ltr   1.336,319 Ltr   1.3
3 (DIESEL 22.439,059 Ltr   17,901 MM   24,146 C 0,000 Ltr 14.702,620 Ltr   17,856 MM   23,510 C 7.736,439 Ltr   7.775,356 Ltr   7.7
B)
4   7.093,553 Ltr   0,000 MM   22,314 C 0,000 Ltr 7.083,104 Ltr   0,000 MM   22,413 C 10,449 Ltr   11,333 Ltr
(KEROSENE)
Reconciliación de Combustible - Por Producto
Producto Stock Inicial Descargas Stock Final Ventas según Stock Ventas por Surtidor Ventas sin pruebas C/R Volumen Inicial (Comp. Temp.) Volumen Final (Comp. T
DIESEL B 22.439,059 Ltr 0,000 Ltr 14.702,620 Ltr 7.736,439 Ltr   7.775,356 Ltr   7.775,356 Ltr   22.181,411 Ltr   14.545,
GAS93   24.384,820 Ltr 0,000 Ltr 17.960,738 Ltr 6.424,082 Ltr   6.423,468 Ltr   6.423,468 Ltr   24.109,573 Ltr   17.771,
GAS97   20.994,869 Ltr 0,000 Ltr 19.665,820 Ltr 1.329,049 Ltr   1.336,319 Ltr   1.336,319 Ltr   20.801,513 Ltr   19.477,
KEROSENE 7.093,553 Ltr 0,000 Ltr 7.083,104 Ltr 10,449 Ltr   11,333 Ltr   11,333 Ltr   7.028,461 Ltr   7.017,
Reconciliación de Combustible - Por Descarga
Producto Volumen del Remito Volumen de Descarga Reconciliación Reconciliación %
No hay registros
Ventas Sin Control por Surtidor
Surtidor   Manguera   Volumen   Monto
No hay registros
Pruebas de Surtidor
Surtidor   Manguera   Producto   Volumen de Producto   Monto Total
No hay registros
Pruebas del surtidor con Retorno
Surtidor   Manguera   Producto   Volumen de Producto   Monto Total
No hay registros
Informe de Stock Por Tanque
Tanque Capacidad   Combustible Vol de Agua Vacio   Volumen Final
1 30.000,000 Ltr   GAS93   0,000 Ltr 10.539,262 Ltr   17.960,738 Ltr
2 30.000,000 Ltr   GAS97   0,000 Ltr   8.834,180 Ltr   19.665,820 Ltr
3 30.000,000 Ltr   DIESEL B   33,067 Ltr 13.764,313 Ltr   14.702,620 Ltr
4 11.000,000 Ltr   KEROSENE   0,000 Ltr   3.366,896 Ltr   7.083,104 Ltr
Descargas por Tanque
Tanque   Volumen
No hay registros
Descargas por Producto
Producto   Volumen
No hay registros
Informe de Stock Por Producto
Combustible   Capacidad   Volumen Final   Vol de Agua   Vacio
DIESEL B   30.000,000 Ltr   14.702,620 Ltr   33,067 Ltr   15.264,313 Ltr
GAS93   30.000,000 Ltr   17.960,738 Ltr   0,000 Ltr   12.039,262 Ltr
GAS97   30.000,000 Ltr   19.665,820 Ltr   0,000 Ltr   10.334,180 Ltr
KEROSENE   11.000,000 Ltr   7.083,104 Ltr   0,000 Ltr   3.916,896 Ltr
Informe de ventas por venta y pago
Surtidor Manguera Combustible Tipo de Venta Tipo de Pago   Volumen Total Monto Total
1   1 GAS93   Ventas PDV   0,000 Ltr   $ 0
2   1 GAS93   Ventas Efectivo   38,213 Ltr   $ 60.000`,
report19:`Usuario: OPERADOR (es)   Estación: 0001 ESTACION DEMO(en) Número: 100000
Rel-5.19.1   Configuración   Operaciones   Gestión de Tanques Reportes   Seguridad
Versión para Imprimir
Opciones de Reporte
Datos del Período   Ventas por Tipo
Ventas de pago
Tipo de Período   Turno
Ventas por producto
Identificación   7733   Ventas de Bomba
Fecha de inicio   18/12/2026 23:09   Ventas por grupo de bomba
Totalizadores
Fecha de Fin   19/12/2026 23:02
Reconciliación de Combustible
Nro de transacción inicial 1667507   Ventas Sin Control por Surtidor
Nro de transacción Final 1668516   Pruebas de Surtidor
Informe de Stock Por Tanque
Nro de Período relativo   1
Descargas de Combustible
Cantidad de Transacciones 1.010
Informe de Stock Por Producto
Informe de ventas por venta y pago
Ver detalle de transacciones   Ventas por PPU
Definir como estándar Cargar
Ventas por Tipo
Tipo de Venta   Volumen Total   Monto Total
Ventas   15.025,925 Ltr   $ 23.439.953
Total   15.025,925 Ltr   $ 23.439.953
Ventas por Pago
Tipo de Pago   Volumen Total   Monto Total
AramcoApp   547,790 Ltr   $ 857.007
Efectivo   4.986,111 Ltr   $ 7.807.924
Flota   1.305,305 Ltr   $ 1.986.801
KLAP   499,953 Ltr   $ 788.088
Maestro (Mastercard debit)   1.265,388 Ltr   $ 1.960.413
Master Card   349,336 Ltr   $ 553.473
PDV   0,000 Ltr   $ 0
Visa   241,978 Ltr   $ 376.483
Visa Electron   5.830,064 Ltr   $ 9.109.764
Total   15.025,925 Ltr   $ 23.439.953
Ventas por producto puro
Producto   Surtidor   Tipo de Venta   Volumen
DIESEL B
3   Ventas   1.133,886 Ltr
4   Ventas   1.652,715 Ltr
5   Ventas   833,006 Ltr
6   Ventas   2.453,300 Ltr
6.072,907 Ltr
GAS93
3   Ventas   1.201,200 Ltr
4   Ventas   1.283,008 Ltr
5   Ventas   1.740,385 Ltr
6   Ventas   1.560,087 Ltr
5.784,680 Ltr
GAS97
3   Ventas   45,677 Ltr
4   Ventas   130,262 Ltr
5   Ventas   160,888 Ltr
6   Ventas   89,747 Ltr
426,574 Ltr
KEROSENE
7   Ventas   5,000 Ltr
5,000 Ltr
Ventas
Combustible   Volumen   Monto
DIESEL B   6.072,907 Ltr   $ 9.222.893
GAS93   5.784,680 Ltr   $ 9.108.092
GAS95B   2.736,764 Ltr   $ 4.401.715
GAS97   426,574 Ltr   $ 699.753
KEROSENE   5,000 Ltr   $ 7.500
Total   $ 23.439.953
Totalizador de Vol Final
Surtidor   Manguera   Volumen Inicial   Volumen Final   Ventas
1   1-GAS93   495,080 Ltr   495,080 Ltr   0,000 Ltr
1   2-GAS95B   197,260 Ltr   197,260 Ltr   0,000 Ltr
1   3-GAS97   518,280 Ltr   518,280 Ltr   0,000 Ltr
1   4-DIESEL B   488,410 Ltr   488,410 Ltr   0,000 Ltr
2   1-GAS93   632,970 Ltr   632,970 Ltr   0,000 Ltr
2   2-GAS95B   320,210 Ltr   320,210 Ltr   0,000 Ltr
2   3-GAS97   572,670 Ltr   572,670 Ltr   0,000 Ltr
2   4-DIESEL B   513,440 Ltr   513,440 Ltr   0,000 Ltr
3   1-GAS93   694.394,600 Ltr   695.595,800 Ltr   1.201,200 Ltr
3   2-GAS95B   939.744,220 Ltr   940.361,860 Ltr   617,640 Ltr
3   3-GAS97   191.407,920 Ltr   191.453,600 Ltr   45,680 Ltr
3   4-DIESEL B   724.036,610 Ltr   725.170,490 Ltr   1.133,880 Ltr
4   1-GAS93   307.014,080 Ltr   308.297,090 Ltr   1.283,010 Ltr
4   2-GAS95B   301.558,590 Ltr   302.174,880 Ltr   616,290 Ltr
4   3-GAS97   244.052,630 Ltr   244.182,890 Ltr   130,260 Ltr
4   4-DIESEL B   448.815,160 Ltr   450.467,870 Ltr   1.652,710 Ltr
5   1-GAS93   743.512,230 Ltr   745.252,620 Ltr   1.740,390 Ltr
5   2-GAS95B   402.563,530 Ltr   403.289,410 Ltr   725,880 Ltr
5   3-GAS97   242.997,190 Ltr   243.158,080 Ltr   160,890 Ltr
5   4-DIESEL B   322.871,370 Ltr   323.704,380 Ltr   833,010 Ltr
6   1-GAS93   791.467,320 Ltr   793.027,410 Ltr   1.560,090 Ltr
6   2-GAS95B   351.910,530 Ltr   352.687,470 Ltr   776,940 Ltr
6   3-GAS97   245.559,840 Ltr   245.649,590 Ltr   89,750 Ltr
6   4-DIESEL B   903.448,450 Ltr   905.901,750 Ltr   2.453,300 Ltr
7   1-KEROSENE   520.903,720 Ltr   520.908,720 Ltr   5,000 Ltr
8   1-KEROSENE   537.274,710 Ltr   537.274,710 Ltr   0,000 Ltr
Total   15.025,920 Ltr
Reconciliación de Combustible - Por Tanque
Tanque   Stock Inicial Altura Agua Inicial Temp. Inicial Descargas Stock Final Altura Final Agua Temp. Final Ventas según Stock Ventas por Surtidor Ventas sin p
1 (GAS93) 15.601,276 Ltr   0,000 MM   23,339 C 9.887,919 Ltr 18.372,297 Ltr   0,000 MM   22,441 C 7.116,898 Ltr   7.153,051 Ltr   7
2 (GAS97) 22.918,730 Ltr   0,000 MM   23,016 C   0,000 Ltr 21.115,770 Ltr   0,000 MM   22,853 C 1.802,960 Ltr   1.794,943 Ltr   1
3 (DIESEL 10.892,135 Ltr   17,636 MM   23,326 C 9.922,165 Ltr 14.812,266 Ltr   16,512 MM   21,954 C 6.002,034 Ltr   6.072,907 Ltr   6
B)
4   7.069,088 Ltr   0,000 MM   22,504 C   0,000 Ltr 7.063,649 Ltr   0,000 MM   22,427 C 5,439 Ltr   5,000 Ltr
(KEROSENE)
Reconciliación de Combustible - Por Producto
Producto Stock Inicial Descargas Stock Final Ventas según Stock Ventas por Surtidor Ventas sin pruebas C/R Volumen Inicial (Comp. Temp.) Volumen Final (Comp.
DIESEL B 10.892,135 Ltr 9.922,165 Ltr 14.812,266 Ltr 6.002,034 Ltr   6.072,907 Ltr   6.072,907 Ltr   10.778,324 Ltr   14.68
GAS93   15.601,276 Ltr 9.887,919 Ltr 18.372,297 Ltr 7.116,898 Ltr   7.153,051 Ltr   7.153,051 Ltr   15.438,006 Ltr   18.20
GAS97   22.918,730 Ltr   0,000 Ltr 21.115,770 Ltr 1.802,960 Ltr   1.794,943 Ltr   1.794,943 Ltr   22.688,198 Ltr   20.90
KEROSENE 7.069,088 Ltr   0,000 Ltr 7.063,649 Ltr 5,439 Ltr   5,000 Ltr   5,000 Ltr   7.002,539 Ltr   6.99
Reconciliación de Combustible - Por Descarga
Producto Volumen del Remito Volumen de Descarga Reconciliación Reconciliación %
DIESEL B   0,000 Ltr   9.922,165 Ltr -9.922,165 Ltr   -100,00%
GAS93   0,000 Ltr   9.887,919 Ltr -9.887,919 Ltr   -100,00%
Advertencia: Hay una o mas descargas sin remito
Ventas Sin Control por Surtidor
Surtidor   Manguera   Volumen   Monto
No hay registros
Pruebas de Surtidor
Surtidor   Manguera   Producto   Volumen de Producto   Monto Total
No hay registros
Pruebas del surtidor con Retorno
Surtidor   Manguera   Producto   Volumen de Producto   Monto Total
No hay registros
Informe de Stock Por Tanque
Tanque Capacidad   Combustible Vol de Agua Vacio   Volumen Final
1   30.000,000 Ltr   GAS93   0,000 Ltr 10.127,703 Ltr   18.372,297 Ltr
2   30.000,000 Ltr   GAS97   0,000 Ltr   7.384,230 Ltr   21.115,770 Ltr
3   30.000,000 Ltr   DIESEL B   29,798 Ltr 13.657,936 Ltr   14.812,266 Ltr
4   11.000,000 Ltr   KEROSENE   0,000 Ltr   3.386,351 Ltr   7.063,649 Ltr
Descargas por Tanque
Tanque   Volumen
1 (GAS93)   9.887,919 Ltr
3 (DIESEL B)   9.922,165 Ltr
Descargas por Producto
Producto   Volumen
DIESEL B   9.922,165 Ltr
GAS93   9.887,919 Ltr
Informe de Stock Por Producto
Combustible   Capacidad   Volumen Final   Vol de Agua   Vacio
DIESEL B   30.000,000 Ltr   14.812,266 Ltr   29,798 Ltr   15.157,936 Ltr
GAS93   30.000,000 Ltr   18.372,297 Ltr   0,000 Ltr   11.627,703 Ltr
GAS97   30.000,000 Ltr   21.115,770 Ltr   0,000 Ltr   8.884,230 Ltr
KEROSENE   11.000,000 Ltr   7.063,649 Ltr   0,000 Ltr   3.936,351 Ltr
Informe de ventas por venta y pago
Surtidor Manguera Combustible Tipo de Venta Tipo de Pago   Volumen Total Monto Total
3   1 GAS93   Ventas Efectivo   503,262 Ltr   $ 792.656
3   1 GAS93   Ventas KLAP   54,752 Ltr   $ 86.000`,
guide:`DISTRIBUIDORA DEMO SPA   R.U.T.: 11.111.111-1
Guia de Despacho Electronica
VENTA AL POR MAYOR DE COMBUSTIBLES
Nº 24533327
Fecha de Emisión: 17-12-2026   Medio de Pago:   Forma de Pago: Pago Credito
Señor(es): ESTACION DEMO SPA
R.U.T.: 22.222.222-2   Nº Cliente: 0000000001
Item Tipo Cod.   Código   Nombre Item   Cantidad Un. Precio Unit. Descto. Recargo   Monto
1   INTERNO 0004000562 DIESEL B - GRANEL (3,0/ NU - 1202)   4,999   M3   1.336.507   0   0   6.681.198
2   INTERNO 0004000578 Gasolina 93 S/P ADITIVADO - GRANEL (3,1/ NU 1203)   5,001   M3   1.010.394   0   0   5.052.980
3   INTERNO 0004000580 Gasolina 97 S/P ADITIVADO - GRANEL (3,1/ NU 1203)   5,003   M3   1.138.580   0   0   5.696.316
Datos de Transporte
Monto Neto   $   17.430.494
IVA (19.00%)   $   3.311.794
Total   $   20.742.288`
};
if(typeof module!=='undefined'&&module.exports)module.exports=F;
else root.FuelReportFixtures=F;
})(typeof window!=='undefined'?window:globalThis);
