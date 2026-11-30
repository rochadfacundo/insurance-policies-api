
import * as dotenv from "dotenv";

dotenv.config({ path: ".env.scripts.backup" });
dotenv.config();

import { obtenerPolizasVigentes } from "../src/companias/mercantil/services/mercantilPolizasService";
import { MercantilPoliza } from "../src/companias/mercantil/models/mercantilModelPolizas";

import { RusCarteraService } from "../src/companias/rus/services/rusCarteraService";
import { RusPropuesta } from "../src/companias/rus/models/rusPropuestasInterfaces";

import {
    formatearFecha,
    restarDias,
    formatearDuracion,
    obtenerMensajeError
} from "../src/utils/utils";

// ============================================================
// CONFIGURACIÓN
// ============================================================

const FECHA_HASTA = formatearFecha(new Date());
const FECHA_DESDE = restarDias(FECHA_HASTA, 365);

const PAGE_SIZE_MERCANTIL = 100;

type CompaniaAuditada = "MERCANTIL" | "RUS";

type TitularidadCodigo = "PROPIO" | "INSTITUCIONAL";

/**
 * Identifica un código comercial que debe consultarse
 * directamente mediante la API de la aseguradora.
 */
interface CodigoAuditado {
    compania: CompaniaAuditada;
    codigo: number;
    titularidad: TitularidadCodigo;
}

/**
 * Representación común de una póliza para comparar
 * las carteras de distintos códigos de una compañía.
 *
 * Conserva tanto el código consultado como el productor
 * informado por la aseguradora para detectar diferencias
 * de titularidad comercial.
 */
interface PolizaAuditada {
    compania: CompaniaAuditada;
    codigoConsultado: number;
    productorInformado: number;
    nombreProductor: string | null;
    numeroPoliza: number;
    polizaAnterior: number | null;
    seccion: number;
    endoso: number;
    documento: string | null;
    asegurado: string;
    bienAsegurado: string;
    inicioVigencia: string;
    finVigencia: string | null;
    estadoPoliza: string | null;
    estadoVigencia: string;
    vigente: boolean;
}

/**
 * Resultado de una consulta individual de cartera.
 *
 * Una consulta fallida nunca debe interpretarse
 * como una cartera vacía.
 */
interface ResultadoAuditoria {
    referencia: CodigoAuditado;
    polizas: PolizaAuditada[];
    error: string | null;
}

const CODIGOS_AUDITADOS: CodigoAuditado[] = [
    {
        compania: "MERCANTIL",
        codigo: 17236,
        titularidad: "PROPIO"
    },
    {
        compania: "MERCANTIL",
        codigo: 99367,
        titularidad: "INSTITUCIONAL"
    },
    {
        compania: "RUS",
        codigo: 17280,
        titularidad: "PROPIO"
    },
    {
        compania: "RUS",
        codigo: 13610,
        titularidad: "INSTITUCIONAL"
    }
];

// ============================================================
// FUNCIONES AUXILIARES
// ============================================================

/**
 * Normaliza valores textuales para realizar comparaciones
 * independientes de mayúsculas, tildes y puntuación.
 */
function normalizarTexto(valor: string): string {

    return valor
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase()
        .replace(/[^A-Z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

/**
 * Normaliza un documento de identidad.
 *
 * Los documentos ausentes o iguales a cero no se utilizan
 * como criterio de coincidencia entre asegurados.
 */
function normalizarDocumento(
    documento: number | string | null | undefined
): string | null {

    const valor = String(documento ?? "")
        .replace(/\D/g, "");

    if (!valor || /^0+$/.test(valor)) {
        return null;
    }

    return valor;
}

/**
 * Genera una clave de identificación de póliza dentro
 * de una aseguradora, contemplando su sección.
 */
function obtenerClavePoliza(
    poliza: PolizaAuditada
): string {

    return `${poliza.compania}:${poliza.seccion}:${poliza.numeroPoliza}`;
}

/**
 * Agrupa elementos por una clave determinada.
 *
 * Permite conservar todas las coincidencias sin
 * sobrescribir registros durante las comparaciones.
 */
function agruparPor<T>(
    elementos: T[],
    obtenerClave: (elemento: T) => string
): Map<string, T[]> {

    const grupos = new Map<string, T[]>();

    for (const elemento of elementos) {

        const clave = obtenerClave(elemento);

        const grupo = grupos.get(clave) ?? [];

        grupo.push(elemento);

        grupos.set(clave, grupo);
    }

    return grupos;
}

// ============================================================
// MERCANTIL ANDINA
// ============================================================

/**
 * Convierte una póliza de Mercantil al formato común
 * utilizado por la auditoría.
 *
 * La vigencia corresponde a la clasificación informada
 * por el endpoint de pólizas vigentes de la compañía.
 *
 * No se descartan pólizas por fechas de facturación
 * ni por ausencia de vencimiento contractual.
 */
function mapearPolizaMercantil(
    poliza: MercantilPoliza,
    codigoConsultado: number
): PolizaAuditada {

    return {
        compania: "MERCANTIL",
        codigoConsultado,
        productorInformado: poliza.productor,
        nombreProductor: poliza.nombreProductor ?? null,
        numeroPoliza: poliza.poliza,
        polizaAnterior: poliza.polizaAnterior || null,
        seccion: poliza.seccion,
        endoso: poliza.endoso,
        documento: normalizarDocumento(poliza.documento),
        asegurado: poliza.nombreAsegurado ?? "",
        bienAsegurado: poliza.bienAsegurado ?? "",
        inicioVigencia: poliza.desde,
        finVigencia: poliza.finPoliza,
        estadoPoliza: null,
        estadoVigencia: "VIGENTE_SEGUN_ENDPOINT",
        vigente: true
    };
}

/**
 * Consulta todas las páginas de pólizas vigentes
 * de un productor de Mercantil Andina.
 *
 * Se utiliza directamente el servicio HTTP para conservar
 * los registros originales y validar la paginación antes
 * de consolidar las pólizas.
 */
async function consultarMercantil(
    codigo: number
): Promise<PolizaAuditada[]> {

    const acumuladas: MercantilPoliza[] = [];

    let offset = 0;

    let totalEsperado: number | null = null;

    do {

        console.log(
            `[MERCANTIL ${codigo}] Consultando offset ${offset}...`
        );

        const respuesta = await obtenerPolizasVigentes(
            codigo,
            PAGE_SIZE_MERCANTIL,
            offset
        );

        if (
            !respuesta ||
            !Array.isArray(respuesta.polizas) ||
            !Number.isInteger(respuesta.total) ||
            respuesta.total < 0
        ) {

            throw new Error(
                `Respuesta inválida de Mercantil para ${codigo}.`
            );
        }

        if (totalEsperado === null) {

            totalEsperado = respuesta.total;

        } else if (respuesta.total !== totalEsperado) {

            throw new Error(
                `El total informado por Mercantil cambió ` +
                `durante la paginación del código ${codigo}.`
            );
        }

        if (
            respuesta.polizas.length === 0 &&
            acumuladas.length < totalEsperado
        ) {

            throw new Error(
                `Página vacía antes de completar ` +
                `la cartera del código ${codigo}.`
            );
        }

        acumuladas.push(...respuesta.polizas);

        offset += respuesta.polizas.length;

    } while (acumuladas.length < totalEsperado);

    if (acumuladas.length !== totalEsperado) {

        throw new Error(
            `Cantidad de registros inesperada para ${codigo}.`
        );
    }

    const consolidadas = new Map<string, PolizaAuditada>();

    for (const original of acumuladas) {

        const poliza = mapearPolizaMercantil(
            original,
            codigo
        );

        const clave = obtenerClavePoliza(poliza);

        const anterior = consolidadas.get(clave);

        if (
            !anterior ||
            poliza.endoso >= anterior.endoso
        ) {

            consolidadas.set(clave, poliza);
        }
    }

    console.log({
        codigo,
        registrosRecibidos: acumuladas.length,
        polizasUnicas: consolidadas.size,
        registrosConsolidados:
            acumuladas.length - consolidadas.size
    });

    return [...consolidadas.values()];
}

// ============================================================
// RÍO URUGUAY
// ============================================================

/**
 * Convierte una propuesta de RUS al formato común
 * utilizado por la auditoría.
 *
 * Una póliza se considera vigente cuando la compañía
 * informa simultáneamente los estados EMITIDA y VIGENTE.
 */
function mapearPolizaRUS(
    propuesta: RusPropuesta,
    codigoConsultado: number
): PolizaAuditada {

    const estadoPoliza = normalizarTexto(
        propuesta.estadoPoliza ?? ""
    );

    const estadoVigencia = normalizarTexto(
        propuesta.vigenciaEstado ?? ""
    );

    return {
        compania: "RUS",
        codigoConsultado,
        productorInformado: propuesta.productor,
        nombreProductor: null,
        numeroPoliza: propuesta.numeroPoliza,
        polizaAnterior: null,
        seccion: propuesta.numeroSeccion,
        endoso: propuesta.endoso,
        documento:
            normalizarDocumento(propuesta.docPersona) ??
            normalizarDocumento(propuesta.cuit),
        asegurado:
            propuesta.nombrePersona ||
            propuesta.razonSocial ||
            "",
        bienAsegurado:
            propuesta.patente ||
            propuesta.interesAsegurable ||
            "",
        inicioVigencia: propuesta.inicioVigencia,
        finVigencia: propuesta.finVigencia ?? null,
        estadoPoliza,
        estadoVigencia,
        vigente:
            estadoPoliza === "EMITIDA" &&
            estadoVigencia === "VIGENTE"
    };
}

/**
 * Reconstruye la cartera de un productor de RUS
 * utilizando el servicio existente.
 *
 * El período consultado coincide con el utilizado
 * habitualmente durante el bootstrap de cartera.
 *
 * No utiliza servicios de sincronización ni realiza
 * escrituras en Firestore.
 */
async function consultarRUS(
    codigo: number
): Promise<PolizaAuditada[]> {

    const service = new RusCarteraService();

    const manager = await service.obtenerCarteraPorRango(
        codigo,
        FECHA_DESDE,
        FECHA_HASTA
    );

    const propuestas = manager.getPropuestas();

    // Las propuestas sin número de póliza no representan
    // pólizas identificables para esta comparación comercial.
    const propuestasConPoliza = propuestas.filter(
        propuesta =>
            Number.isFinite(propuesta.numeroPoliza) &&
            propuesta.numeroPoliza > 0
    );

    console.log({
        codigo,
        propuestasRecuperadas: propuestas.length,
        propuestasConPoliza: propuestasConPoliza.length,
        propuestasSinPoliza:
            propuestas.length - propuestasConPoliza.length
    });

    return propuestasConPoliza.map(
        propuesta => mapearPolizaRUS(propuesta, codigo)
    );
}

// ============================================================
// CONSULTA DE CARTERAS
// ============================================================

/**
 * Ejecuta la consulta correspondiente a una aseguradora.
 *
 * Los errores se registran explícitamente para evitar
 * conclusiones incorrectas sobre códigos cuya cartera
 * no pudo recuperarse.
 */
async function consultarCodigo(
    referencia: CodigoAuditado
): Promise<ResultadoAuditoria> {

    console.log("\n========================================");

    console.log(
        `${referencia.compania} - ${referencia.codigo}`
    );

    console.log(
        `Titularidad: ${referencia.titularidad}`
    );

    console.log("========================================");

    const inicio = Date.now();

    try {

        const polizas =
            referencia.compania === "MERCANTIL"
                ? await consultarMercantil(referencia.codigo)
                : await consultarRUS(referencia.codigo);

        return {
            referencia,
            polizas,
            error: null
        };

    } catch (error) {

        const mensaje = obtenerMensajeError(error);

        console.error(
            `Error consultando ${referencia.codigo}: ${mensaje}`
        );

        return {
            referencia,
            polizas: [],
            error: mensaje
        };

    } finally {

        console.log(
            `Duración: ${formatearDuracion(Date.now() - inicio)}`
        );
    }
}

// ============================================================
// ANÁLISIS DE TITULARIDAD
// ============================================================

/**
 * Presenta los códigos de productor efectivamente
 * informados por la aseguradora.
 *
 * Una diferencia entre el código consultado y el código
 * informado requiere revisión comercial.
 */
function mostrarTitularidad(
    resultado: ResultadoAuditoria
): void {

    if (resultado.error !== null) {
        return;
    }

    const grupos = agruparPor(
        resultado.polizas,
        poliza => String(poliza.productorInformado)
    );

    console.log(
        `\nTITULARIDAD INFORMADA - ` +
        `${resultado.referencia.compania} ` +
        `${resultado.referencia.codigo}`
    );

    console.table(
        [...grupos.entries()].map(([codigo, polizas]) => ({
            codigoConsultado: resultado.referencia.codigo,
            productorInformado: codigo,
            nombreProductor:
                polizas[0]?.nombreProductor ?? "No informado",
            polizas: polizas.length,
            vigentes: polizas.filter(p => p.vigente).length,
            coincideCodigo:
                codigo === String(resultado.referencia.codigo)
        }))
    );

    const diferencias = resultado.polizas.filter(
        poliza =>
            poliza.productorInformado !==
            resultado.referencia.codigo
    );

    if (diferencias.length > 0) {

        console.log("\nDIFERENCIAS DE TITULARIDAD:");

        console.table(
            diferencias.map(poliza => ({
                poliza: poliza.numeroPoliza,
                seccion: poliza.seccion,
                endoso: poliza.endoso,
                consultado: poliza.codigoConsultado,
                informado: poliza.productorInformado,
                vigente: poliza.vigente
            }))
        );
    }
}

/**
 * Presenta la distribución de pólizas según los estados
 * informados por la aseguradora.
 */
function mostrarEstados(
    resultado: ResultadoAuditoria
): void {

    if (resultado.error !== null) {
        return;
    }

    const grupos = agruparPor(
        resultado.polizas,
        poliza =>
            `${poliza.estadoPoliza ?? "NO INFORMADO"} / ` +
            `${poliza.estadoVigencia}`
    );

    console.log(
        `\nESTADOS - ${resultado.referencia.compania} ` +
        `${resultado.referencia.codigo}`
    );

    console.table(
        [...grupos.entries()].map(([estado, polizas]) => ({
            estado,
            cantidad: polizas.length
        }))
    );

    // Detalle de las pólizas vigentes del código institucional
// para verificar su pertenencia comercial antes de modificar
// las vinculaciones del productor en Firestore.
if (
    resultado.referencia.compania === "RUS" &&
    resultado.referencia.codigo === 13610
) {

    console.log("\nPÓLIZAS VIGENTES DEL CÓDIGO INSTITUCIONAL:");

    console.table(
        resultado.polizas
            .filter(poliza => poliza.vigente)
            .map(poliza => ({
                poliza: poliza.numeroPoliza,
                seccion: poliza.seccion,
                endoso: poliza.endoso,
                productor: poliza.productorInformado,
                asegurado: poliza.asegurado,
                bienAsegurado: poliza.bienAsegurado,
                inicioVigencia: poliza.inicioVigencia,
                finVigencia: poliza.finVigencia
            }))
    );
}
}

// ============================================================
// COMPARACIÓN DE CARTERAS
// ============================================================

/**
 * Identifica pólizas que aparecen simultáneamente
 * en el código propio y en el institucional.
 *
 * La coincidencia se determina mediante compañía,
 * sección y número de póliza.
 */
function compararNumerosPoliza(
    propias: PolizaAuditada[],
    institucionales: PolizaAuditada[]
): void {

    const indiceInstitucional = agruparPor(
        institucionales,
        obtenerClavePoliza
    );

    const coincidencias = propias.flatMap(propia => {

        const encontradas =
            indiceInstitucional.get(
                obtenerClavePoliza(propia)
            ) ?? [];

        return encontradas.map(institucional => ({
            poliza: propia.numeroPoliza,
            seccion: propia.seccion,
            codigoPropio: propia.codigoConsultado,
            codigoInstitucional:
                institucional.codigoConsultado,
            endosoPropio: propia.endoso,
            endosoInstitucional: institucional.endoso,
            vigentePropio: propia.vigente,
            vigenteInstitucional: institucional.vigente,
            productorInformadoPropio:
                propia.productorInformado,
            productorInformadoInstitucional:
                institucional.productorInformado
        }));
    });

    console.log("\nCOINCIDENCIAS POR NÚMERO DE PÓLIZA:");

    console.log(`Total: ${coincidencias.length}`);

    console.table(coincidencias);
}

/**
 * Identifica posibles relaciones entre pólizas
 * anteriores y renovaciones de Mercantil.
 *
 * La relación informada por la API constituye un
 * indicio de continuidad contractual entre códigos.
 */
function compararPolizasAnteriores(
    propias: PolizaAuditada[],
    institucionales: PolizaAuditada[]
): void {

    const indiceInstitucional = agruparPor(
        institucionales,
        obtenerClavePoliza
    );

    const coincidencias = propias.flatMap(propia => {

        if (!propia.polizaAnterior) {
            return [];
        }

        const clave =
            `${propia.compania}:${propia.seccion}:` +
            `${propia.polizaAnterior}`;

        const anteriores =
            indiceInstitucional.get(clave) ?? [];

        return anteriores.map(anterior => ({
            polizaPropia: propia.numeroPoliza,
            polizaAnterior: anterior.numeroPoliza,
            seccion: propia.seccion,
            codigoPropio: propia.codigoConsultado,
            codigoInstitucional:
                anterior.codigoConsultado,
            vigentePropia: propia.vigente,
            vigenteAnterior: anterior.vigente
        }));
    });

    console.log("\nCOINCIDENCIAS POR PÓLIZA ANTERIOR:");

    console.log(`Total: ${coincidencias.length}`);

    console.table(coincidencias);
}

/**
 * Detecta asegurados presentes en ambas carteras
 * mediante su documento de identidad.
 *
 * Una coincidencia de asegurado no demuestra por sí
 * sola una transferencia de cartera, ya que una persona
 * puede contratar pólizas con diferentes productores.
 */
function compararAsegurados(
    propias: PolizaAuditada[],
    institucionales: PolizaAuditada[]
): void {

    const propiasConDocumento = propias.filter(
        poliza => poliza.documento !== null
    );

    const institucionalesConDocumento =
        institucionales.filter(
            poliza => poliza.documento !== null
        );

    const indicePropio = agruparPor(
        propiasConDocumento,
        poliza => poliza.documento!
    );

    const indiceInstitucional = agruparPor(
        institucionalesConDocumento,
        poliza => poliza.documento!
    );

    const coincidencias = [];

    for (const [documento, polizasPropias] of indicePropio) {

        const polizasInstitucionales =
            indiceInstitucional.get(documento);

        if (!polizasInstitucionales) {
            continue;
        }

        coincidencias.push({
            referencia: `ASEGURADO_${coincidencias.length + 1}`,
            polizasPropias: polizasPropias
                .map(p => `${p.seccion}/${p.numeroPoliza}`)
                .join(", "),
            polizasInstitucionales: polizasInstitucionales
                .map(p => `${p.seccion}/${p.numeroPoliza}`)
                .join(", "),
            vigentesPropias: polizasPropias
                .filter(p => p.vigente).length,
            vigentesInstitucionales: polizasInstitucionales
                .filter(p => p.vigente).length
        });
    }

    console.log("\nCOINCIDENCIAS POR DOCUMENTO DEL ASEGURADO:");

    console.log(
        `Asegurados compartidos: ${coincidencias.length}`
    );

    console.table(coincidencias);

    console.log({
        polizasPropiasSinDocumento:
            propias.length - propiasConDocumento.length,
        polizasInstitucionalesSinDocumento:
            institucionales.length -
            institucionalesConDocumento.length
    });
}

/**
 * Compara las carteras propias e institucionales
 * de una misma aseguradora.
 *
 * Si alguna consulta falló, la comparación se omite
 * para evitar interpretar resultados incompletos.
 */
function compararCarteras(
    compania: CompaniaAuditada,
    resultados: ResultadoAuditoria[]
): void {

    const propio = resultados.find(
        resultado =>
            resultado.referencia.compania === compania &&
            resultado.referencia.titularidad === "PROPIO"
    );

    const institucional = resultados.find(
        resultado =>
            resultado.referencia.compania === compania &&
            resultado.referencia.titularidad === "INSTITUCIONAL"
    );

    console.log("\n========================================");
    console.log(`COMPARACIÓN DE CARTERAS - ${compania}`);
    console.log("========================================");

    if (
        !propio ||
        !institucional ||
        propio.error !== null ||
        institucional.error !== null
    ) {

        console.warn(
            "Comparación omitida por consultas incompletas."
        );

        return;
    }

    compararNumerosPoliza(
        propio.polizas,
        institucional.polizas
    );

    if (compania === "MERCANTIL") {

        compararPolizasAnteriores(
            propio.polizas,
            institucional.polizas
        );
    }

    compararAsegurados(
        propio.polizas,
        institucional.polizas
    );
}

// ============================================================
// PRESENTACIÓN DE RESULTADOS
// ============================================================

/**
 * Presenta el resumen general de las cuatro carteras,
 * diferenciando consultas exitosas de consultas fallidas.
 */
function mostrarResumen(
    resultados: ResultadoAuditoria[]
): void {

    console.log("\n========================================");
    console.log("RESUMEN GENERAL DE CARTERAS");
    console.log("========================================");

    console.table(
        resultados.map(resultado => {

            const consultaExitosa = resultado.error === null;

            return {
                compania: resultado.referencia.compania,
                codigo: resultado.referencia.codigo,
                titularidad: resultado.referencia.titularidad,
                recuperadas: consultaExitosa
                    ? resultado.polizas.length
                    : "NO DISPONIBLE",
                vigentes: consultaExitosa
                    ? resultado.polizas.filter(p => p.vigente).length
                    : "NO DISPONIBLE",
                otrosEstados: consultaExitosa
                    ? resultado.polizas.filter(p => !p.vigente).length
                    : "NO DISPONIBLE",
                resultado: consultaExitosa
                    ? "OK"
                    : "ERROR"
            };
        })
    );

    const errores = resultados.filter(
        resultado => resultado.error !== null
    );

    if (errores.length > 0) {

        console.log("\nCONSULTAS CON ERRORES:");

        console.table(
            errores.map(resultado => ({
                compania: resultado.referencia.compania,
                codigo: resultado.referencia.codigo,
                error: resultado.error
            }))
        );

        process.exitCode = 1;
    }
}

// ============================================================
// EJECUCIÓN PRINCIPAL
// ============================================================

/**
 * Audita las carteras asociadas a los códigos propios
 * e institucionales utilizados por Gerardo Maffoni.
 *
 * Las consultas se ejecutan secuencialmente por productor.
 * Cada servicio administra internamente su paginación
 * y concurrencia.
 *
 * El procedimiento es exclusivamente de lectura.
 */
async function main(): Promise<void> {

    const inicio = Date.now();

    console.log("========================================");
    console.log("AUDITORÍA DE CARTERA MAFFONI");
    console.log("MODO SOLO LECTURA");
    console.log("========================================");

    console.log(`Fecha desde RUS: ${FECHA_DESDE}`);
    console.log(`Fecha hasta RUS: ${FECHA_HASTA}`);

    console.log(
        "Mercantil: consulta directa de pólizas vigentes."
    );

    const resultados: ResultadoAuditoria[] = [];

    for (const referencia of CODIGOS_AUDITADOS) {

        const resultado = await consultarCodigo(referencia);

        resultados.push(resultado);
    }

    for (const resultado of resultados) {

        mostrarTitularidad(resultado);

        mostrarEstados(resultado);
    }

    compararCarteras("MERCANTIL", resultados);

    compararCarteras("RUS", resultados);

    mostrarResumen(resultados);

    console.log(
        `\nDuración total: ${formatearDuracion(Date.now() - inicio)}`
    );

    console.log(
        "No se realizaron escrituras en Firestore."
    );
}

main().catch(error => {

    console.error("\nERROR GENERAL DE LA AUDITORÍA:");

    console.error(obtenerMensajeError(error));

    process.exitCode = 1;
});
