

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
// CONFIGURACIÓN
// ============================================================

const APLICAR = process.argv.includes("--aplicar");

const TOTAL_PAS_ESPERADO = 328;
const TOTAL_CODIGOS_ESPERADO = 722;

const MAFFONI_ID = "excel-mat-104193";
const ROCCATAGLIATA_ID = "excel-mat-104411";

const EJECUTIVA_ANDREA = "andrea-collia";
const EJECUTIVA_CLAUDIA = "claudia-andrade";
const EJECUTIVA_JESSICA = "jessica-tassone";

/**
 * Información comercial confirmada para incorporar
 * productores vinculados a Gerardo Maffoni.
 *
 * El vínculo comercial no implica dependencia organizativa.
 * Cada productor conserva una ejecutiva asignada directamente.
 */
interface NuevoProductorMaffoni {
    nombre: string;
    matricula: string;
    ejecutivaId: string;
    companias: CodigoAseguradora[];
}

/**
 * Configuración esperada de los productores existentes
 * que no requieren modificaciones durante esta migración.
 */
interface ProductorExistenteMaffoni {
    matricula: string;
    ejecutivaId: string;
}

/**
 * Productores cuya identidad, matrícula y situación
 * comercial fueron confirmadas durante la auditoría.
 */
const NUEVOS_PRODUCTORES: NuevoProductorMaffoni[] = [
    {
        nombre: "GSCHWIND LISANDRO",
        matricula: "101540",
        ejecutivaId: EJECUTIVA_JESSICA,
        companias: [
            {
                aseguradoraId: "mercantil-andina",
                codigos: ["96942"],
                estado: "PROPIO",
                valorOriginal: "96942",
                observacion:
                    "Código propio confirmado comercialmente el 30/11/2026."
            }
        ]
    },
    {
        nombre: "COLANDER GABRIEL",
        matricula: "110410",
        ejecutivaId: EJECUTIVA_ANDREA,
        companias: [
            {
                aseguradoraId: "atm",
                codigos: ["15485"],
                estado: "PROPIO",
                valorOriginal: "15485",
                observacion:
                    "Apertura de código informada comercialmente el 30/11/2026."
            }
        ]
    }
];

/**
 * Productores existentes cuya configuración comercial
 * debe permanecer intacta.
 */
const PRODUCTORES_SIN_CAMBIOS: ProductorExistenteMaffoni[] = [
    {
        matricula: "103463",
        ejecutivaId: EJECUTIVA_CLAUDIA
    },
    {
        matricula: "84476",
        ejecutivaId: EJECUTIVA_JESSICA
    },
    {
        matricula: "104164",
        ejecutivaId: EJECUTIVA_ANDREA
    },
    {
        matricula: "103910",
        ejecutivaId: EJECUTIVA_CLAUDIA
    },
    {
        matricula: "104337",
        ejecutivaId: EJECUTIVA_CLAUDIA
    },
    {
        matricula: "96974",
        ejecutivaId: EJECUTIVA_ANDREA
    },
    {
        matricula: "106944",
        ejecutivaId: EJECUTIVA_ANDREA
    }
];

// ============================================================
// FUNCIONES AUXILIARES
// ============================================================

/**
 * Normaliza nombres para detectar posibles duplicaciones
 * independientemente del orden, las tildes y la puntuación.
 */
function normalizarNombre(nombre: string): string {

    return nombre
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase()
        .replace(/[^A-Z0-9\s]/g, " ")
        .trim()
        .split(/\s+/)
        .sort()
        .join(" ");
}

/**
 * Obtiene un productor existente mediante su matrícula.
 *
 * La matrícula debe identificar un único documento
 * y coincidir con el identificador utilizado en la
 * importación original.
 */
function obtenerProductorExistente(
    productores: PASVersionado[],
    matricula: string
): PASVersionado {

    const coincidencias = productores.filter(
        registro =>
            registro.productor.matricula === matricula
    );

    const registro = coincidencias[0];

    if (coincidencias.length !== 1 || !registro) {

        throw new Error(
            `La matrícula ${matricula} no identifica un único PAS.`
        );
    }

    if (registro.productor.id !== `excel-mat-${matricula}`) {

        throw new Error(
            `Identificador inesperado para la matrícula ${matricula}.`
        );
    }

    return registro;
}

/**
 * Construye un nuevo PAS a partir de información
 * comercial previamente confirmada.
 *
 * Los campos desconocidos se mantienen sin informar.
 * No se asigna un productor superior porque Maffoni
 * representa un vínculo comercial y no organizativo.
 */
function crearPAS(
    referencia: NuevoProductorMaffoni
): PAS {

    return {
        id: `excel-mat-${referencia.matricula}`,
        nombre: referencia.nombre,
        matricula: referencia.matricula,
        estado: "ACTIVO",
        clasificacion: null,
        vinculo: "MAFFONI",
        actividadPrincipal: null,
        tieneRC: null,
        estadoRC: "DESCONOCIDO",
        ejecutivaId: referencia.ejecutivaId,
        contacto: {},
        companias: referencia.companias,
        otrasCompanias: [],
        particularidades: null,
        productorSuperiorId: null,
        tipoGestion: "EJECUTIVA_ASIGNADA",
        origen: "EXCEL"
    };
}

/**
 * Contabiliza los códigos comerciales registrados,
 * independientemente de su estado o aseguradora.
 */
function contarCodigos(productores: PAS[]): number {

    return productores.reduce(
        (total, productor) =>
            total + productor.companias.reduce(
                (subtotal, compania) =>
                    subtotal + compania.codigos.length,
                0
            ),
        0
    );
}

/**
 * Contabiliza las vinculaciones comerciales existentes
 * entre productores y aseguradoras.
 */
function contarVinculaciones(productores: PAS[]): number {

    return productores.reduce(
        (total, productor) =>
            total + productor.companias.length,
        0
    );
}

// ============================================================
// VALIDACIONES DEL ESTADO ACTUAL
// ============================================================

/**
 * Verifica que la base de datos corresponda al estado
 * esperado después de finalizar la migración de Isasa.
 *
 * Evita ejecutar este procedimiento sobre una base
 * modificada o repetir accidentalmente la migración.
 */
function validarEstadoInicial(productores: PAS[]): void {

    if (productores.length !== TOTAL_PAS_ESPERADO) {

        throw new Error(
            `Cantidad inesperada de PAS. ` +
            `Esperados: ${TOTAL_PAS_ESPERADO}. ` +
            `Encontrados: ${productores.length}.`
        );
    }

    const totalCodigos = contarCodigos(productores);

    if (totalCodigos !== TOTAL_CODIGOS_ESPERADO) {

        throw new Error(
            `Cantidad inesperada de códigos comerciales. ` +
            `Esperados: ${TOTAL_CODIGOS_ESPERADO}. ` +
            `Encontrados: ${totalCodigos}.`
        );
    }
}

/**
 * Comprueba que un productor vinculado a Maffoni
 * tenga una relación exclusivamente comercial,
 * sin dependencia de un productor superior.
 */
function validarGestionComercial(
    productor: PAS,
    ejecutivaEsperada: string
): void {

    if (
        productor.estado !== "ACTIVO" ||
        productor.vinculo !== "MAFFONI" ||
        productor.tipoGestion !== "EJECUTIVA_ASIGNADA" ||
        productor.productorSuperiorId !== null ||
        productor.ejecutivaId !== ejecutivaEsperada
    ) {

        throw new Error(
            `Configuración comercial inesperada para ` +
            `${productor.nombre} (${productor.id}).`
        );
    }
}

/**
 * Verifica la identidad y configuración actual de
 * Gerardo Maffoni sin modificar sus códigos comerciales.
 */
function validarMaffoni(
    productores: PASVersionado[]
): void {

    const registro = obtenerProductorExistente(
        productores,
        "104193"
    );

    const productor = registro.productor;

    if (
        productor.id !== MAFFONI_ID ||
        normalizarNombre(productor.nombre) !==
            normalizarNombre("MAFFONI GERARDO") ||
        productor.estado !== "ACTIVO" ||
        productor.vinculo !== "DIRECTO" ||
        productor.ejecutivaId !== EJECUTIVA_CLAUDIA ||
        productor.tipoGestion !== "EJECUTIVA_ASIGNADA" ||
        productor.productorSuperiorId !== null
    ) {

        throw new Error(
            "La configuración actual de Gerardo Maffoni " +
            "no coincide con la auditoría."
        );
    }
}

/**
 * Comprueba que los siete productores previamente
 * identificados mantengan sus asignaciones comerciales.
 */
function validarProductoresSinCambios(
    productores: PASVersionado[]
): void {

    for (const referencia of PRODUCTORES_SIN_CAMBIOS) {

        const registro = obtenerProductorExistente(
            productores,
            referencia.matricula
        );

        validarGestionComercial(
            registro.productor,
            referencia.ejecutivaId
        );
    }
}

/**
 * Verifica la identidad de Viviana Roccatagliata y
 * su asignación actual a Andrea Collia.
 *
 * La modificación se limita exclusivamente al campo
 * ejecutivaId, según la confirmación comercial recibida.
 */
function validarRoccatagliata(
    productores: PASVersionado[]
): PASVersionado {

    const registro = obtenerProductorExistente(
        productores,
        "104411"
    );

    const productor = registro.productor;

    if (
        productor.id !== ROCCATAGLIATA_ID ||
        normalizarNombre(productor.nombre) !==
            normalizarNombre(
                "ROCCATAGLIATA VIVIANA FERNANDA"
            )
    ) {

        throw new Error(
            "No se pudo verificar la identidad de Roccatagliata."
        );
    }

    validarGestionComercial(
        productor,
        EJECUTIVA_ANDREA
    );

    return registro;
}

// ============================================================
// VALIDACIONES DE ALTAS
// ============================================================

/**
 * Verifica que los productores nuevos no existan
 * previamente por ID, matrícula o nombre normalizado.
 *
 * También controla duplicaciones entre las propias
 * altas previstas por la migración.
 */
function validarAltas(
    existentes: PAS[],
    altas: PAS[]
): void {

    const ids = new Set(
        existentes.map(productor => productor.id)
    );

    const matriculas = new Set(
        existentes
            .map(productor => productor.matricula)
            .filter(
                (matricula): matricula is string =>
                    matricula !== null
            )
    );

    const nombres = new Set(
        existentes.map(
            productor => normalizarNombre(productor.nombre)
        )
    );

    for (const productor of altas) {

        const nombreProductor = productor.nombre;

        if (!esPASValido(productor)) {

            throw new Error(`PAS inválido: ${nombreProductor}.`);
        }

        if (!productor.matricula) {

            throw new Error(`El productor ${productor.nombre} no tiene matrícula.`);
        }

        const nombreNormalizado = normalizarNombre(productor.nombre);

        if (ids.has(productor.id)) {

            throw new Error(`ID duplicado: ${productor.id}.`);
        }

        if (matriculas.has(productor.matricula)) {

            throw new Error(`Matrícula duplicada: ${productor.matricula}.`);
        }

        if (nombres.has(nombreNormalizado)) {

            throw new Error(`Nombre duplicado: ${productor.nombre}.`);
        }

        ids.add(productor.id);
        matriculas.add(productor.matricula);
        nombres.add(nombreNormalizado);
    }
}

/**
 * Verifica la unicidad global de los códigos comerciales
 * dentro de cada aseguradora.
 *
 * Esta validación incluye el nuevo código ATM 15485
 * y evita asignarlo si ya pertenece a otro productor.
 */
function validarCodigosComerciales(productores: PAS[]): void {

    const titulares = new Map<string, string>();

    for (const productor of productores) {

        for (const compania of productor.companias) {

            for (const codigo of compania.codigos) {

                const clave = `${compania.aseguradoraId.trim()}:${codigo.trim()}`;

                const titularAnterior = titulares.get(clave);

                if (titularAnterior !== undefined) {

                    throw new Error(
                        `Código comercial duplicado: ${clave}. ` +
                        `Documentos involucrados: ` +
                        `${titularAnterior} y ${productor.id}.`
                    );
                }

                titulares.set(clave, productor.id);
            }
        }
    }
}

/**
 * Verifica la existencia y el estado activo de las
 * ejecutivas involucradas en la migración.
 *
 * No se modifican documentos de ejecutivas.
 */
async function validarEjecutivas(firestore: ReturnType<typeof FirebaseConfig.getFirestore>): Promise<void> {

    const ids = [
        EJECUTIVA_ANDREA,
        EJECUTIVA_CLAUDIA,
        EJECUTIVA_JESSICA
    ];

    for (const id of ids) {

        const documento = await firestore
            .collection("ejecutivas")
            .doc(id)
            .get();

        if (!documento.exists) {

            throw new Error(`No existe la ejecutiva ${id}.`);
        }

        if (documento.data()?.activa !== true) {

            throw new Error(`La ejecutiva ${id} no figura como activa.`);
        }
    }
}

// ============================================================
// CONSTRUCCIÓN DEL PLAN DE MIGRACIÓN
// ============================================================

/**
 * Construye un plan de dos incorporaciones y una
 * actualización, utilizando la versión actual del
 * documento que será modificado.
 */
function construirPlan(productores: PASVersionado[]): PlanMigracionPAS {

    const roccatagliata = validarRoccatagliata(productores);

    const altas = NUEVOS_PRODUCTORES.map(crearPAS);

    return {
        altas,
        actualizaciones: [
            {
                id: roccatagliata.productor.id,
                versionEsperada: roccatagliata.version,
                cambios: {
                    ejecutivaId: EJECUTIVA_CLAUDIA
                }
            }
        ]
    };
}

/**
 * Proyecta en memoria el estado final de los productores
 * sin realizar escrituras en Firestore.
 *
 * Permite validar integralmente el resultado esperado
 * antes de aplicar el plan de migración.
 */
function proyectarProductores(existentes: PAS[], plan: PlanMigracionPAS): PAS[] {

    const actualizaciones = new Map(
        plan.actualizaciones.map(
            actualizacion => [
                actualizacion.id,
                actualizacion.cambios
            ]
        )
    );

    const actualizados = existentes.map(productor => {

        const cambios = actualizaciones.get(productor.id);

        return cambios
            ? { ...productor, ...cambios }
            : productor;
    });

    return [
        ...actualizados,
        ...plan.altas
    ];
}

// ============================================================
// VALIDACIONES DEL ESTADO PROYECTADO
// ============================================================

/**
 * Verifica la integridad de las relaciones organizativas
 * de todos los productores después de la migración.
 *
 * Detecta referencias inexistentes, dependencias de
 * productores inactivos y relaciones circulares.
 */
function validarRelacionesOrganizativas(
    productores: PAS[]
): void {

    const porId = new Map(
        productores.map(
            productor => [productor.id, productor]
        )
    );

    for (const productor of productores) {

        const productorId = productor.id;

        if (!esPASValido(productor)) {

            throw new Error(`PAS inválido en la proyección: ${productorId}.`);
        }

        const visitados = new Set<string>([productor.id]);

        let superiorId = productor.productorSuperiorId;

        while (superiorId) {

            if (visitados.has(superiorId)) {

                throw new Error(`Relación organizativa circular: ${productor.id}.`);
            }

            const superior = porId.get(superiorId);

            if (!superior) {

                throw new Error(`Productor superior inexistente: ${superiorId}.`);
            }

            if (
                productor.estado === "ACTIVO" &&
                superior.estado !== "ACTIVO"
            ) {

                throw new Error(
                    `Productor activo vinculado a un superior ` +
                    `inactivo: ${productor.id}.`
                );
            }

            visitados.add(superiorId);

            superiorId = superior.productorSuperiorId;
        }
    }
}

/**
 * Contabiliza productores gestionados directamente
 * por una ejecutiva determinada.
 */
function contarPorEjecutiva(
    productores: PAS[],
    ejecutivaId: string
): number {

    return productores.filter(
        productor =>
            productor.tipoGestion === "EJECUTIVA_ASIGNADA" &&
            productor.ejecutivaId === ejecutivaId
    ).length;
}

/**
 * Comprueba que el plan produzca exclusivamente
 * las modificaciones comerciales previstas.
 */
function validarCantidades(
    existentes: PAS[],
    proyectados: PAS[],
    plan: PlanMigracionPAS
): void {

    if (
        plan.altas.length !== 2 ||
        plan.actualizaciones.length !== 1 ||
        proyectados.length !== 330
    ) {

        throw new Error(
            "Cantidad inesperada de operaciones de migración."
        );
    }

    if (
        contarCodigos(proyectados) !==
        contarCodigos(existentes) + 2
    ) {

        throw new Error(
            "La migración debe incorporar exactamente dos códigos."
        );
    }

    if (
        contarVinculaciones(proyectados) !==
        contarVinculaciones(existentes) + 2
    ) {

        throw new Error(
            "La migración debe incorporar dos vinculaciones comerciales."
        );
    }

    const gestionDirecta = proyectados.filter(
        productor =>
            productor.tipoGestion === "EJECUTIVA_ASIGNADA"
    ).length;

    const gestionOrganizador = proyectados.filter(
        productor =>
            productor.tipoGestion === "GESTIONADO_POR_ORGANIZADOR"
    ).length;

    if (
        gestionDirecta !== 309 ||
        gestionOrganizador !== 19
    ) {

        throw new Error(
            "Distribución inesperada de los tipos de gestión."
        );
    }

    if (
        contarPorEjecutiva(proyectados, EJECUTIVA_ANDREA) !== 76 ||
        contarPorEjecutiva(proyectados, EJECUTIVA_CLAUDIA) !== 69 ||
        contarPorEjecutiva(proyectados, EJECUTIVA_JESSICA) !== 51
    ) {

        throw new Error(
            "Distribución inesperada de productores por ejecutiva."
        );
    }

    const vinculados = proyectados.filter(
        productor =>
            productor.vinculo === "MAFFONI" &&
            productor.matricula !== null
    );

    if (vinculados.length !== 10) {

        throw new Error(
            `Se esperaban diez PAS matriculados vinculados a Maffoni. ` +
            `Encontrados: ${vinculados.length}.`
        );
    }
}

// ============================================================
// PRESENTACIÓN DEL PLAN
// ============================================================

/**
 * Presenta las altas, actualizaciones y variaciones
 * cuantitativas previstas antes de ejecutar la migración.
 */
function mostrarPlan(
    existentes: PAS[],
    proyectados: PAS[],
    plan: PlanMigracionPAS
): void {

    console.log("\n========================================");
    console.log("PRODUCTORES A INCORPORAR");
    console.log("========================================");

    console.table(
        plan.altas.map(productor => ({
            id: productor.id,
            nombre: productor.nombre,
            matricula: productor.matricula,
            ejecutiva: productor.ejecutivaId,
            vinculo: productor.vinculo,
            tipoGestion: productor.tipoGestion
        }))
    );

    console.log("\nCÓDIGOS COMERCIALES NUEVOS:");

    console.table(
        plan.altas.flatMap(productor =>
            productor.companias.flatMap(compania =>
                compania.codigos.map(codigo => ({
                    productor: productor.nombre,
                    aseguradora: compania.aseguradoraId,
                    codigo,
                    estado: compania.estado
                }))
            )
        )
    );

    console.log("\n========================================");
    console.log("PRODUCTORES A ACTUALIZAR");
    console.log("========================================");

    console.table(
        plan.actualizaciones.map(actualizacion => {

            const anterior = existentes.find(
                productor =>
                    productor.id === actualizacion.id
            );

            return {
                id: actualizacion.id,
                nombre: anterior?.nombre,
                ejecutivaAnterior: anterior?.ejecutivaId,
                ejecutivaNueva: actualizacion.cambios.ejecutivaId
            };
        })
    );

    console.log("\n========================================");
    console.log("DISTRIBUCIÓN POR EJECUTIVA");
    console.log("========================================");

    console.table(
        [
            EJECUTIVA_ANDREA,
            EJECUTIVA_CLAUDIA,
            EJECUTIVA_JESSICA
        ].map(ejecutivaId => ({
            ejecutiva: ejecutivaId,
            antes: contarPorEjecutiva(existentes, ejecutivaId),
            despues: contarPorEjecutiva(proyectados, ejecutivaId)
        }))
    );

    console.log("\n========================================");
    console.log("RESUMEN DE MIGRACIÓN");
    console.log("========================================");

    console.table({
        productoresAntes: existentes.length,
        productoresDespues: proyectados.length,
        incorporaciones: plan.altas.length,
        actualizaciones: plan.actualizaciones.length,
        codigosAntes: contarCodigos(existentes),
        codigosDespues: contarCodigos(proyectados),
        vinculacionesAntes: contarVinculaciones(existentes),
        vinculacionesDespues: contarVinculaciones(proyectados),
        totalOperaciones:
            plan.altas.length + plan.actualizaciones.length
    });

    console.log("\nDOCUMENTOS EXCLUIDOS DE ESTA MIGRACIÓN:");
    console.log("- Gerardo Maffoni.");
    console.log("- Gerardo Tartalo.");
    console.log("- Los siete vinculados sin cambios.");
}

// ============================================================
// EJECUCIÓN PRINCIPAL
// ============================================================

/**
 * Ejecuta la primera etapa de regularización de los
 * productores vinculados comercialmente a Maffoni.
 *
 * Por defecto funciona en modo simulación. La escritura
 * requiere indicar explícitamente el argumento --aplicar.
 */
async function main(): Promise<void> {

    console.log("========================================");
    console.log("MIGRACIÓN VINCULADOS MAFFONI");
    console.log("ETAPA 1 - PRODUCTORES VINCULADOS");
    console.log(
        APLICAR ? "MODO APLICACIÓN" : "MODO SIMULACIÓN"
    );
    console.log("========================================");

    const firestore = FirebaseConfig.getFirestore();

    const repository = new FirestorePASRepository(firestore);

    const versionados =
        await repository.obtenerTodosVersionados();

    const existentes = versionados.map(
        registro => registro.productor
    );

    validarEstadoInicial(existentes);

    validarMaffoni(versionados);

    validarProductoresSinCambios(versionados);

    await validarEjecutivas(firestore);

    validarCodigosComerciales(existentes);

    const plan = construirPlan(versionados);

    validarAltas(existentes, plan.altas);

    const proyectados = proyectarProductores(
        existentes,
        plan
    );

    validarCodigosComerciales(proyectados);

    validarRelacionesOrganizativas(proyectados);

    validarCantidades(
        existentes,
        proyectados,
        plan
    );

    mostrarPlan(
        existentes,
        proyectados,
        plan
    );

    console.log("\nTodas las validaciones fueron satisfactorias.");

    if (!APLICAR) {

        console.log("\nSIMULACIÓN FINALIZADA.");
        console.log("No se realizaron escrituras en Firestore.");
        console.log(
            "Para aplicar la migración, utilizar --aplicar."
        );

        return;
    }

    const resultado = await repository.aplicarMigracion(plan);

    console.log("\n========================================");
    console.log("MIGRACIÓN APLICADA CORRECTAMENTE");
    console.log("========================================");

    console.table(resultado);
}

main().catch(error => {

    console.error("\nError durante la migración:", error);

    process.exitCode = 1;
});
