
import * as dotenv from "dotenv";

dotenv.config({ path: ".env.scripts.backup" });
dotenv.config();

import { FirebaseConfig } from "../src/config/firebaseConfig";
import { FirestorePASRepository } from "../src/repositories/firestorePASRepository";

import { PAS } from "../src/models/pas";
import { CodigoAseguradora } from "../src/models/aseguradora";

import {
    PASVersionado,
    PlanMigracionPAS
} from "../src/models/migracionPAS";

import { esPASValido } from "../src/validators/pasValidator";

// ============================================================
// CONFIGURACIÓN DE LA MIGRACIÓN
// ============================================================

const APLICAR = process.argv.includes("--aplicar");

const TAHIEL_ID = "excel-mat-96252";
const VASQUEZ_ID = "excel-mat-108825";
const ANDREA_ID = "andrea-collia";

const RUS = "rio-uruguay";
const MERCANTIL = "mercantil-andina";
const FEDERACION = "federacion-patronal";
const RIVADAVIA = "rivadavia";
const ATM = "atm";

const FECHA_CONFIRMACION = "03/12/2026";

/**
 * Estado esperado de la colección antes de ejecutar
 * la migración de Carneiro.
 *
 * Permite detectar modificaciones posteriores a la
 * última auditoría general.
 */
const ESTADO_INICIAL = {
    productores: 343,
    codigos: 762,
    vinculaciones: 1185,
    gestionados: 31,
    directos: 310,
    andrea: 76
};

/**
 * Estado esperado después de incorporar a María Agustina
 * y registrar el código adicional de Tahiel.
 */
const ESTADO_FINAL = {
    productores: 344,
    codigos: 766,
    vinculaciones: 1189,
    gestionados: 32,
    directos: 310,
    andrea: 76
};

// ============================================================
// NORMALIZACIÓN
// ============================================================

/**
 * Normaliza los componentes de un nombre para comparar
 * registros independientemente de su orden y acentuación.
 *
 * @param nombre - Nombre que se desea normalizar.
 * @returns Componentes normalizados del nombre.
 */
function normalizarNombre(nombre: string): string[] {

    return nombre
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase()
        .replace(/[^A-Z0-9\s]/g, " ")
        .split(/\s+/)
        .filter(Boolean)
        .sort();
}

/**
 * Detecta posibles coincidencias de identidad mediante
 * los componentes de los nombres.
 *
 * Se utiliza como medida preventiva para evitar altas
 * duplicadas, no como confirmación definitiva de identidad.
 */
function coincideNombre(
    referencia: string,
    candidato: string
): boolean {

    const partesReferencia = normalizarNombre(referencia);
    const partesCandidato = normalizarNombre(candidato);

    if (
        partesReferencia.length < 2 ||
        partesCandidato.length < 2
    ) {
        return false;
    }

    return (
        partesReferencia.every(
            parte => partesCandidato.includes(parte)
        ) ||
        partesCandidato.every(
            parte => partesReferencia.includes(parte)
        )
    );
}

// ============================================================
// INDICADORES GENERALES
// ============================================================

/**
 * Calcula los indicadores comerciales y organizativos
 * utilizados para controlar el resultado de la migración.
 *
 * Los códigos se contabilizan por aseguradora y código.
 * Las vinculaciones corresponden a los registros existentes
 * dentro de las compañías de cada productor.
 */
function obtenerIndicadores(productores: PAS[]) {

    const codigos = new Set<string>();

    let vinculaciones = 0;

    for (const productor of productores) {

        vinculaciones += productor.companias.length;

        for (const compania of productor.companias) {

            for (const codigo of compania.codigos) {

                codigos.add(
                    `${compania.aseguradoraId}:${codigo.trim()}`
                );
            }
        }
    }

    return {
        productores: productores.length,

        codigos: codigos.size,

        vinculaciones,

        gestionados: productores.filter(
            productor =>
                productor.tipoGestion ===
                "GESTIONADO_POR_ORGANIZADOR"
        ).length,

        directos: productores.filter(
            productor =>
                productor.tipoGestion ===
                "EJECUTIVA_ASIGNADA"
        ).length,

        andrea: productores.filter(
            productor =>
                productor.tipoGestion ===
                    "EJECUTIVA_ASIGNADA" &&
                productor.ejecutivaId === ANDREA_ID
        ).length
    };
}

type IndicadoresPAS = ReturnType<typeof obtenerIndicadores>;

/**
 * Comprueba que los indicadores coincidan exactamente
 * con el estado esperado para la etapa correspondiente.
 *
 * @throws Error si se detectan diferencias.
 */
function validarIndicadores(
    actuales: IndicadoresPAS,
    esperados: IndicadoresPAS,
    etapa: string
): void {

    const claves = Object.keys(
        esperados
    ) as Array<keyof IndicadoresPAS>;

    for (const clave of claves) {

        if (actuales[clave] !== esperados[clave]) {

            throw new Error(
                `[${etapa}] Indicador ${clave} incorrecto. ` +
                `Esperado: ${esperados[clave]}. ` +
                `Encontrado: ${actuales[clave]}.`
            );
        }
    }
}

// ============================================================
// VALIDACIÓN DE CÓDIGOS COMERCIALES
// ============================================================

/**
 * Verifica que cada código comercial tenga una única
 * vinculación dentro de su aseguradora.
 *
 * La validación incluye todos los estados comerciales,
 * incluso aquellos pendientes de revisión.
 *
 * @throws Error si existe algún código duplicado.
 */
function validarCodigosComerciales(
    productores: PAS[]
): void {

    const titulares = new Map<string, string>();

    for (const productor of productores) {

        for (const compania of productor.companias) {

            for (const codigo of compania.codigos) {

                const clave =
                    `${compania.aseguradoraId}:${codigo.trim()}`;

                const titularExistente = titulares.get(clave);

                if (titularExistente !== undefined) {

                    throw new Error(
                        `Código comercial duplicado: ${clave}. ` +
                        `Productores: ${titularExistente} ` +
                        `y ${productor.id}.`
                    );
                }

                titulares.set(clave, productor.id);
            }
        }
    }
}

/**
 * Comprueba que un código comercial todavía no se encuentre
 * registrado en ningún productor de la colección.
 */
function validarCodigoDisponible(
    productores: PAS[],
    aseguradoraId: string,
    codigo: string
): void {

    const titular = productores.find(
        productor =>
            productor.companias.some(
                compania =>
                    compania.aseguradoraId === aseguradoraId &&
                    compania.codigos.some(
                        registrado =>
                            registrado.trim() === codigo
                    )
            )
    );

    if (titular) {

        throw new Error(
            `El código ${aseguradoraId}:${codigo} ` +
            `ya pertenece a ${titular.nombre} (${titular.id}).`
        );
    }
}

// ============================================================
// VALIDACIÓN DE TAHIEL CARNEIRO
// ============================================================

/**
 * Recupera a Tahiel y verifica que su situación comercial
 * coincida con la última auditoría realizada.
 *
 * No se permite continuar si cambiaron sus códigos,
 * clasificación o asignación organizativa.
 */
function obtenerTahiel(
    registros: PASVersionado[]
): PASVersionado {

    const coincidencias = registros.filter(
        registro =>
            registro.productor.id === TAHIEL_ID ||
            registro.productor.matricula === "96252"
    );

    if (coincidencias.length !== 1) {

        throw new Error(
            "No se pudo identificar de manera única a Tahiel."
        );
    }

    const registro = coincidencias[0];

    if (!registro) {

        throw new Error(
            "No se encontró el registro de Tahiel."
        );
    }

    const tahiel = registro.productor;

    if (
        tahiel.id !== TAHIEL_ID ||
        tahiel.matricula !== "96252" ||
        !coincideNombre("TAHIEL CARNEIRO", tahiel.nombre) ||
        tahiel.estado !== "ACTIVO" ||
        tahiel.clasificacion !== "FULL" ||
        tahiel.vinculo !== "DIRECTO" ||
        tahiel.ejecutivaId !== ANDREA_ID ||
        tahiel.tipoGestion !== "EJECUTIVA_ASIGNADA" ||
        tahiel.productorSuperiorId !== null
    ) {

        throw new Error(
            "La situación comercial de Tahiel no coincide " +
            "con la auditoría previa."
        );
    }

    validarCompaniasTahiel(tahiel);

    return registro;
}

/**
 * Verifica las compañías y códigos actuales de Tahiel.
 *
 * Los valores originales y las observaciones existentes
 * se conservan durante la actualización.
 */
function validarCompaniasTahiel(tahiel: PAS): void {

    const esperadas: CodigoAseguradora[] = [
        {
            aseguradoraId: MERCANTIL,
            codigos: ["13529"],
            estado: "PROPIO"
        },
        {
            aseguradoraId: RUS,
            codigos: ["10107"],
            estado: "PROPIO"
        },
        {
            aseguradoraId: FEDERACION,
            codigos: ["34909"],
            estado: "PROPIO"
        },
        {
            aseguradoraId: RIVADAVIA,
            codigos: [],
            estado: "SIN_CODIGO"
        },
        {
            aseguradoraId: ATM,
            codigos: ["9839"],
            estado: "PROPIO"
        }
    ];

    if (tahiel.companias.length !== esperadas.length) {

        throw new Error(
            "Cambió la cantidad de compañías de Tahiel."
        );
    }

    for (const esperada of esperadas) {

        const coincidencias = tahiel.companias.filter(
            compania =>
                compania.aseguradoraId ===
                    esperada.aseguradoraId &&
                compania.estado === esperada.estado &&
                compania.codigos.length ===
                    esperada.codigos.length &&
                esperada.codigos.every(
                    codigo => compania.codigos.includes(codigo)
                )
        );

        if (coincidencias.length !== 1) {

            throw new Error(
                "La compañía de Tahiel no coincide " +
                `con lo esperado: ${esperada.aseguradoraId}.`
            );
        }
    }
}

// ============================================================
// VALIDACIÓN DE NUEVOS REGISTROS
// ============================================================

/**
 * Comprueba que María Agustina no se encuentre registrada
 * mediante otro identificador, matrícula o variante del nombre.
 *
 * También verifica la disponibilidad de los cuatro códigos
 * comerciales que se incorporarán durante la migración.
 */
function validarDisponibilidad(
    productores: PAS[]
): void {

    const existente = productores.find(
        productor =>
            productor.id === VASQUEZ_ID ||
            productor.matricula?.trim() === "108825" ||
            coincideNombre(
                "MARIA AGUSTINA VASQUEZ",
                productor.nombre
            )
    );

    if (existente) {

        throw new Error(
            "Se encontró una posible coincidencia de " +
            `María Agustina: ${existente.nombre} (${existente.id}).`
        );
    }

    validarCodigoDisponible(productores, RUS, "13777");

    validarCodigoDisponible(productores, ATM, "14936");

    validarCodigoDisponible(productores, FEDERACION, "37380");

    validarCodigoDisponible(productores, RUS, "17414");
}

// ============================================================
// CONSTRUCCIÓN DE LA MIGRACIÓN
// ============================================================

/**
 * Construye las compañías actualizadas de Tahiel.
 *
 * El código RUS 13777 se conserva como un registro separado
 * en estado REVISAR, ya que su titularidad figura en el
 * catálogo pero su utilización comercial no fue confirmada.
 *
 * El código operativo 10107 mantiene su estado PROPIO.
 */
function construirCompaniasTahiel(
    tahiel: PAS
): CodigoAseguradora[] {

    return [
        ...tahiel.companias.map(compania => ({
            ...compania,
            codigos: [...compania.codigos]
        })),
        {
            aseguradoraId: RUS,
            codigos: ["13777"],
            estado: "REVISAR",
            valorOriginal: "13777",
            observacion:
                "Código identificado en el catálogo activo de RUS " +
                "como Cuenta 2 de Tahiel Carneiro, matrícula 96252. " +
                `Utilización comercial no confirmada el ${FECHA_CONFIRMACION}. ` +
                "Pendiente de determinar si corresponde a un código " +
                "propio o a un subcódigo."
        }
    ];
}

/**
 * Construye un código propio de María Agustina a partir
 * de la información comercial relevada.
 *
 * @param aseguradoraId - Identificador de la aseguradora.
 * @param codigo - Código comercial informado.
 * @param observacionAdicional - Información complementaria.
 */
function construirCodigoPropio(
    aseguradoraId: string,
    codigo: string,
    observacionAdicional = ""
): CodigoAseguradora {

    return {
        aseguradoraId,
        codigos: [codigo],
        estado: "PROPIO",
        valorOriginal: codigo,
        observacion: (
            "Código informado en la planilla comercial. " +
            `Confirmación comercial general del ${FECHA_CONFIRMACION}. ` +
            observacionAdicional
        ).trim()
    };
}

/**
 * Construye el nuevo registro de María Agustina Vasquez.
 *
 * Tahiel se utiliza como referente técnico de la organización,
 * mientras que Javier cumple la función de atención comercial.
 *
 * Esta representación evita duplicar titulares de códigos
 * o incorporar como PAS a personas cuya matrícula no fue
 * confirmada.
 */
function construirVasquez(): PAS {

    return {
        id: VASQUEZ_ID,

        nombre: "MARIA AGUSTINA VASQUEZ",

        matricula: "108825",

        estado: "ACTIVO",

        clasificacion: null,

        vinculo: "CARNEIRO",

        actividadPrincipal: null,

        tieneRC: null,

        estadoRC: "DESCONOCIDO",

        ejecutivaId: null,

        tipoGestion: "GESTIONADO_POR_ORGANIZADOR",

        productorSuperiorId: TAHIEL_ID,

        contacto: {},

        companias: [
            construirCodigoPropio(
                ATM,
                "14936"
            ),
            construirCodigoPropio(
                FEDERACION,
                "37380"
            ),
            construirCodigoPropio(
                RUS,
                "17414",
                "El código no figura en el catálogo local auditado."
            )
        ],

        otrasCompanias: [],

        particularidades:
            "Productora vinculada comercialmente a la " +
            "organización Carneiro. Atención comercial a cargo " +
            "de Javier Carneiro. Se utiliza a Tahiel Carneiro " +
            "como referente técnico de la organización, sin " +
            "establecer una titularidad organizativa formal. " +
            "Ejecutiva de referencia: Andrea Collia. " +
            `Información comercial confirmada el ${FECHA_CONFIRMACION}.`,

        origen: "EXCEL"
    };
}

/**
 * Construye el plan de migración compuesto por un alta
 * y una actualización versionada.
 *
 * La actualización de Tahiel afecta exclusivamente
 * al campo companias.
 */
function construirPlan(
    registroTahiel: PASVersionado
): PlanMigracionPAS {

    const companias = construirCompaniasTahiel(
        registroTahiel.productor
    );

    const tahielActualizado: PAS = {
        ...registroTahiel.productor,
        companias
    };

    const vasquez = construirVasquez();

    if (!esPASValido(tahielActualizado)) {

        throw new Error(
            "La estructura proyectada de Tahiel es inválida."
        );
    }

    if (!esPASValido(vasquez)) {

        throw new Error(
            "La estructura de María Agustina es inválida."
        );
    }

    return {
        altas: [vasquez],

        actualizaciones: [
            {
                id: TAHIEL_ID,

                cambios: {
                    companias
                },

                versionEsperada: registroTahiel.version
            }
        ]
    };
}

// ============================================================
// PROYECCIÓN DE LA COLECCIÓN
// ============================================================

/**
 * Aplica el plan sobre una representación en memoria
 * de la colección, sin realizar escrituras en Firestore.
 */
function proyectarProductores(
    productores: PAS[],
    plan: PlanMigracionPAS
): PAS[] {

    const actualizaciones = new Map(
        plan.actualizaciones.map(
            actualizacion => [
                actualizacion.id,
                actualizacion.cambios
            ] as const
        )
    );

    return [
        ...productores.map(productor => ({
            ...productor,
            ...actualizaciones.get(productor.id)
        })),
        ...plan.altas
    ];
}

/**
 * Verifica la coherencia de las relaciones organizativas.
 *
 * Comprueba asignaciones directas, existencia de superiores,
 * ausencia de referencias circulares y consistencia
 * de los productores gestionados por organizadores.
 */
function validarRelacionesOrganizativas(
    productores: PAS[]
): void {

    const indice = new Map(
        productores.map(
            productor => [productor.id, productor] as const
        )
    );

    for (const productor of productores) {

        const productorId = productor.id;

        if (!esPASValido(productor)) {
        
            throw new Error(
                `Estructura inválida: ${productorId}.`
            );
        }
        if (!productor.tipoGestion) {

            throw new Error(
                `Productor sin tipo de gestión: ${productor.id}.`
            );
        }

        if (
            productor.tipoGestion === "EJECUTIVA_ASIGNADA" &&
            !productor.ejecutivaId
        ) {

            throw new Error(
                `Productor sin ejecutiva: ${productor.id}.`
            );
        }

        if (
            productor.tipoGestion !== "EJECUTIVA_ASIGNADA" &&
            productor.ejecutivaId !== null
        ) {

            throw new Error(
                `Asignación de ejecutiva incompatible: ${productor.id}.`
            );
        }

        if (
            productor.tipoGestion ===
                "GESTIONADO_POR_ORGANIZADOR" &&
            !productor.productorSuperiorId
        ) {

            throw new Error(
                `Productor sin organizador: ${productor.id}.`
            );
        }

        const visitados = new Set<string>([productor.id]);

        let superiorId = productor.productorSuperiorId;

        while (superiorId) {

            if (visitados.has(superiorId)) {

                throw new Error(
                    `Relación organizativa circular: ${productor.id}.`
                );
            }

            visitados.add(superiorId);

            const superior = indice.get(superiorId);

            if (!superior) {

                throw new Error(
                    `Productor superior inexistente: ${superiorId}.`
                );
            }

            if (
                productor.estado === "ACTIVO" &&
                superior.estado !== "ACTIVO"
            ) {

                throw new Error(
                    `Productor superior inactivo: ${superiorId}.`
                );
            }

            superiorId = superior.productorSuperiorId;
        }
    }
}

/**
 * Comprueba que la colección proyectada coincida con
 * las decisiones comerciales adoptadas para Carneiro.
 */
function validarProyeccion(
    productores: PAS[],
    plan: PlanMigracionPAS
): void {

    if (
        plan.altas.length !== 1 ||
        plan.actualizaciones.length !== 1
    ) {

        throw new Error(
            "La migración debe contener un alta y una actualización."
        );
    }

    validarIndicadores(
        obtenerIndicadores(productores),
        ESTADO_FINAL,
        "PROYECCIÓN"
    );

    validarCodigosComerciales(productores);

    validarRelacionesOrganizativas(productores);

    const tahiel = productores.find(
        productor => productor.id === TAHIEL_ID
    );

    const vasquez = productores.find(
        productor => productor.id === VASQUEZ_ID
    );

    if (!tahiel || !vasquez) {

        throw new Error(
            "No se encontraron los productores proyectados."
        );
    }

    const codigoOperativo = tahiel.companias.some(
        compania =>
            compania.aseguradoraId === RUS &&
            compania.estado === "PROPIO" &&
            compania.codigos.includes("10107")
    );

    const codigoEnRevision = tahiel.companias.some(
        compania =>
            compania.aseguradoraId === RUS &&
            compania.estado === "REVISAR" &&
            compania.codigos.includes("13777")
    );

    if (!codigoOperativo || !codigoEnRevision) {

        throw new Error(
            "Los códigos RUS de Tahiel no coinciden " +
            "con la clasificación acordada."
        );
    }

    if (
        tahiel.ejecutivaId !== ANDREA_ID ||
        tahiel.tipoGestion !== "EJECUTIVA_ASIGNADA" ||
        vasquez.productorSuperiorId !== TAHIEL_ID ||
        vasquez.ejecutivaId !== null ||
        vasquez.tipoGestion !== "GESTIONADO_POR_ORGANIZADOR"
    ) {

        throw new Error(
            "La estructura organizativa proyectada es incorrecta."
        );
    }

    const gestionadosPorTahiel = productores.filter(
        productor =>
            productor.tipoGestion ===
                "GESTIONADO_POR_ORGANIZADOR" &&
            productor.productorSuperiorId === TAHIEL_ID
    );

    if (
        gestionadosPorTahiel.length !== 1 ||
        gestionadosPorTahiel[0]?.id !== VASQUEZ_ID
    ) {

        throw new Error(
            "La organización Carneiro no coincide " +
            "con la estructura esperada."
        );
    }
}

// ============================================================
// PRESENTACIÓN DEL PLAN
// ============================================================

/**
 * Presenta los cambios y los indicadores resultantes
 * antes de realizar cualquier escritura.
 */
function mostrarPlan(
    actuales: PAS[],
    proyectados: PAS[],
    registroTahiel: PASVersionado,
    plan: PlanMigracionPAS
): void {

    console.log("\n========================================");
    console.log("ACTUALIZACIÓN DE TAHIEL CARNEIRO");
    console.log("========================================");

    console.log("\nCOMPAÑÍAS ACTUALES:");

    console.dir(
        registroTahiel.productor.companias,
        { depth: null }
    );

    console.log("\nCOMPAÑÍAS PROYECTADAS:");

    console.dir(
        proyectados.find(
            productor => productor.id === TAHIEL_ID
        )?.companias,
        { depth: null }
    );

    console.log("\n========================================");
    console.log("ALTA DE MARÍA AGUSTINA VASQUEZ");
    console.log("========================================");

    console.dir(plan.altas, { depth: null });

    console.log("\n========================================");
    console.log("RESUMEN DE LA MIGRACIÓN");
    console.log("========================================");

    const inicial = obtenerIndicadores(actuales);

    const final = obtenerIndicadores(proyectados);

    const claves = Object.keys(
        inicial
    ) as Array<keyof IndicadoresPAS>;

    console.table(
        claves.map(clave => ({
            indicador: clave,
            actual: inicial[clave],
            proyectado: final[clave],
            diferencia: final[clave] - inicial[clave]
        }))
    );

    console.log("Altas:", plan.altas.length);

    console.log(
        "Actualizaciones:",
        plan.actualizaciones.length
    );

    console.log(
        "Total de operaciones:",
        plan.altas.length + plan.actualizaciones.length
    );
}

// ============================================================
// EJECUCIÓN PRINCIPAL
// ============================================================

/**
 * Ejecuta la migración de la organización Carneiro.
 *
 * Por defecto funciona exclusivamente en modo simulación.
 * La persistencia requiere el argumento explícito --aplicar.
 *
 * Las operaciones se realizan mediante el repositorio
 * versionado para evitar escrituras parciales.
 */
async function main(): Promise<void> {

    console.log("========================================");
    console.log("MIGRACIÓN ORGANIZACIÓN CARNEIRO");
    console.log(
        "MODO:",
        APLICAR ? "APLICACIÓN" : "SIMULACIÓN"
    );
    console.log("========================================");

    const firestore = FirebaseConfig.getFirestore();

    const repository = new FirestorePASRepository(
        firestore
    );

    const registros = await repository.obtenerTodosVersionados();

    const productores = registros.map(
        registro => registro.productor
    );

    // Verifica que la colección conserve el estado auditado.
    validarIndicadores(
        obtenerIndicadores(productores),
        ESTADO_INICIAL,
        "ESTADO INICIAL"
    );

    validarCodigosComerciales(productores);

    // Verifica que Andrea continúe siendo una ejecutiva activa.
    const andrea = await firestore
        .collection("ejecutivas")
        .doc(ANDREA_ID)
        .get();

    if (
        !andrea.exists ||
        andrea.data()?.["activa"] !== true
    ) {

        throw new Error(
            "Andrea Collia no existe o no se encuentra activa."
        );
    }

    const registroTahiel = obtenerTahiel(registros);

    validarDisponibilidad(productores);

    const plan = construirPlan(registroTahiel);

    const proyectados = proyectarProductores(
        productores,
        plan
    );

    validarProyeccion(proyectados, plan);

    mostrarPlan(
        productores,
        proyectados,
        registroTahiel,
        plan
    );

    if (!APLICAR) {

        console.log("\n========================================");
        console.log("SIMULACIÓN FINALIZADA");
        console.log("========================================");

        console.log(
            "Todas las validaciones finalizaron correctamente."
        );

        console.log(
            "No se realizaron escrituras en Firestore."
        );

        console.log(
            "Utilizar --aplicar para confirmar la migración."
        );

        return;
    }

    const resultado = await repository.aplicarMigracion(plan);

    console.log("\n========================================");
    console.log("MIGRACIÓN APLICADA");
    console.log("========================================");

    console.table([resultado]);

    console.log(
        "Ejecutar las auditorías generales para verificar " +
        "el estado final de la colección."
    );
}

main().catch(error => {

    console.error(
        "Error durante la migración de Carneiro:",
        error
    );

    process.exitCode = 1;
});
