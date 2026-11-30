
import * as dotenv from "dotenv";

dotenv.config({ path: ".env.scripts.backup" });
dotenv.config();

import { FirebaseConfig } from "../src/config/firebaseConfig";
import { FirestorePASRepository } from "../src/repositories/firestorePASRepository";
import { PAS } from "../src/models/pas";
import { CodigoAseguradora } from "../src/models/aseguradora";
import {
    PASVersionado,
    PlanMigracionPAS,
    CamposActualizablesPAS
} from "../src/models/migracionPAS";
import { esPASValido } from "../src/validators/pasValidator";

// ============================================================
// CONFIGURACIÓN
// ============================================================

const APLICAR = process.argv.includes("--aplicar");

const ORGANIZADOR_ID = "excel-mat-92331";

const TOTAL_PRODUCTORES_ESPERADO = 315;

/**
 * Información necesaria para incorporar un productor
 * perteneciente a la organización Alfieri.
 */
interface NuevoProductorAlfieri {
    nombre: string;
    matricula: string;
    companias: CodigoAseguradora[];
}

// ============================================================
// CÓDIGOS COMERCIALES
// ============================================================

/**
 * Construye un registro comercial a partir de un código
 * confirmado por el área comercial.
 */
function crearCodigo(
    aseguradoraId: string,
    codigo: string,
    estado: CodigoAseguradora["estado"] = "PROPIO"
): CodigoAseguradora {

    return {
        aseguradoraId,
        codigos: [codigo],
        estado,
        valorOriginal: codigo,
        observacion: "Incorporado durante la migración de la organización Alfieri."
    };
}

// ============================================================
// PRODUCTORES NUEVOS
// ============================================================

const NUEVOS_PRODUCTORES: NuevoProductorAlfieri[] = [
    {
        nombre: "GATICA CLAUDIA NORMA",
        matricula: "101781",
        companias: [
            crearCodigo("atm", "10813"),
            crearCodigo("rio-uruguay", "15105")
        ]
    },
    {
        nombre: "SALMONE GABRIELA AYELEN",
        matricula: "83849",
        companias: [
            crearCodigo("rio-uruguay", "15524")
        ]
    },
    {
        nombre: "ALVES AGOSTINA",
        matricula: "83619",
        companias: [
            crearCodigo("rio-uruguay", "17460")
        ]
    }
];

// ============================================================
// FUNCIONES AUXILIARES
// ============================================================

/**
 * Normaliza los nombres para detectar posibles duplicados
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
 * Recupera un productor mediante su matrícula y verifica
 * que coincida con la identidad y gestión previamente auditadas.
 */
function obtenerProductorExistente(
    registros: PASVersionado[],
    matricula: string,
    nombreEsperado: string,
    ejecutivaEsperada: string
): PASVersionado {

    const coincidencias = registros.filter(
        registro => registro.productor.matricula === matricula
    );

    const registro = coincidencias[0];

    if (coincidencias.length !== 1 || !registro) {
        throw new Error(
            `Cantidad inesperada de coincidencias para ${matricula}.`
        );
    }

    const productor = registro.productor;

    if (
        productor.id !== `excel-mat-${matricula}` ||
        productor.nombre !== nombreEsperado ||
        productor.estado !== "ACTIVO" ||
        productor.tipoGestion !== "EJECUTIVA_ASIGNADA" ||
        productor.ejecutivaId !== ejecutivaEsperada ||
        productor.productorSuperiorId !== null
    ) {
        throw new Error(
            `El productor ${nombreEsperado} no coincide con la auditoría previa.`
        );
    }

    return registro;
}

/**
 * Verifica que un código propio previamente auditado
 * continúe registrado en el productor correspondiente.
 */
function validarCodigoExistente(
    productor: PAS,
    aseguradoraId: string,
    codigo: string
): void {

    const coincidencias = productor.companias.filter(
        compania =>
            compania.aseguradoraId === aseguradoraId &&
            compania.estado === "PROPIO" &&
            compania.codigos.includes(codigo)
    );

    if (coincidencias.length !== 1) {
        throw new Error(
            `Código existente no verificado: ${productor.nombre} - ` +
            `${aseguradoraId} - ${codigo}.`
        );
    }
}

/**
 * Comprueba que los códigos comerciales proyectados
 * sean únicos en toda la colección de productores.
 *
 * La validación contempla tanto duplicados internos
 * como códigos compartidos entre diferentes PAS.
 */
function validarCodigosComerciales(productores: PAS[]): void {

    const titulares = new Map<string, string>();

    for (const productor of productores) {

        for (const compania of productor.companias) {

            for (const codigo of compania.codigos) {

                const clave =
                    `${compania.aseguradoraId.trim()}:${codigo.trim()}`;

                const titularAnterior = titulares.get(clave);

                if (titularAnterior !== undefined) {
                    throw new Error(
                        `Código duplicado ${clave}: ` +
                        `${titularAnterior} / ${productor.id}.`
                    );
                }

                titulares.set(clave, productor.id);
            }
        }
    }
}

/**
 * Construye un nuevo PAS conservando como desconocidos
 * aquellos datos que no fueron informados comercialmente.
 */
function crearPAS(datos: NuevoProductorAlfieri): PAS {

    return {
        id: `excel-mat-${datos.matricula}`,
        nombre: datos.nombre,
        matricula: datos.matricula,
        estado: "ACTIVO",
        clasificacion: null,
        vinculo: "ALFIERI",
        actividadPrincipal: null,
        tieneRC: null,
        estadoRC: "DESCONOCIDO",
        ejecutivaId: null,
        contacto: {},
        companias: datos.companias,
        otrasCompanias: [],
        particularidades:
            "Importado desde la hoja PAS ORGANIZACION ALFIERI.",
        productorSuperiorId: ORGANIZADOR_ID,
        tipoGestion: "GESTIONADO_POR_ORGANIZADOR",
        origen: "EXCEL"
    };
}

/**
 * Define los cambios necesarios para trasladar la gestión
 * directa de un productor hacia su organizador.
 */
function crearCambiosGestion(): CamposActualizablesPAS {

    return {
        vinculo: "ALFIERI",
        ejecutivaId: null,
        productorSuperiorId: ORGANIZADOR_ID,
        tipoGestion: "GESTIONADO_POR_ORGANIZADOR"
    };
}

// ============================================================
// CONSTRUCCIÓN DEL PLAN DE MIGRACIÓN
// ============================================================

/**
 * Construye las altas y actualizaciones utilizando
 * las versiones actuales de los documentos de Firestore.
 *
 * No realiza escrituras en la base de datos.
 */
function construirPlan(
    registros: PASVersionado[]
): PlanMigracionPAS {

    const alfieri = obtenerProductorExistente(
        registros,
        "92331",
        "ALFIERI EMILIANO",
        "jessica-tassone"
    );

    const alves = obtenerProductorExistente(
        registros,
        "53566",
        "ALVES DANIEL FERNANDO",
        "jessica-tassone"
    );

    const flores = obtenerProductorExistente(
        registros,
        "101722",
        "MARCELA ALEJANDRA FLORES",
        "jessica-tassone"
    );

    const gil = obtenerProductorExistente(
        registros,
        "38410",
        "GIL ALEJANDRO (ALFIERI)",
        "jessica-tassone"
    );

    const rey = obtenerProductorExistente(
        registros,
        "85762",
        "REY ANA",
        "andrea-collia"
    );

    validarCodigoExistente(alfieri.productor, "atm", "10238");
    validarCodigoExistente(alves.productor, "rio-uruguay", "15037");
    validarCodigoExistente(flores.productor, "rio-uruguay", "15550");
    validarCodigoExistente(gil.productor, "rio-uruguay", "15526");
    validarCodigoExistente(rey.productor, "federacion-patronal", "34541");

    return {
        altas: NUEVOS_PRODUCTORES.map(crearPAS),

        actualizaciones: [
            {
                id: alfieri.productor.id,
                versionEsperada: alfieri.version,
                cambios: {
                    companias: [
                        ...alfieri.productor.companias,
                        crearCodigo("rio-uruguay", "7900"),
                        crearCodigo("rio-uruguay", "15951", "SUBCODIGO")
                    ]
                }
            },
            {
                id: alves.productor.id,
                versionEsperada: alves.version,
                cambios: crearCambiosGestion()
            },
            {
                id: flores.productor.id,
                versionEsperada: flores.version,
                cambios: {
                    ...crearCambiosGestion(),
                    companias: [
                        ...flores.productor.companias,
                        crearCodigo("atm", "11223")
                    ]
                }
            },
            {
                id: gil.productor.id,
                versionEsperada: gil.version,
                cambios: crearCambiosGestion()
            },
            {
                id: rey.productor.id,
                versionEsperada: rey.version,

                // Ana Rey conserva su ejecutiva directa.
                // El vínculo organizativo es independiente
                // de su modalidad de atención comercial.
                cambios: {
                    vinculo: "ALFIERI",
                    productorSuperiorId: ORGANIZADOR_ID,
                    companias: [
                        ...rey.productor.companias,
                        crearCodigo("rio-uruguay", "16717")
                    ]
                }
            }
        ]
    };
}

// ============================================================
// VALIDACIÓN DEL PLAN
// ============================================================

/**
 * Verifica que las altas no dupliquen productores existentes
 * por ID, matrícula o nombre completo normalizado.
 */
function validarAltas(
    productores: PAS[],
    altas: PAS[]
): void {

    const ids = new Set(productores.map(pas => pas.id));

    const matriculas = new Set(
        productores.map(pas => pas.matricula)
    );

    const nombres = new Set(
        productores.map(pas => normalizarNombre(pas.nombre))
    );

    for (const alta of altas) {

        const nombre = normalizarNombre(alta.nombre);

        if (
            ids.has(alta.id) ||
            !alta.matricula ||
            matriculas.has(alta.matricula) ||
            nombres.has(nombre)
        ) {
            throw new Error(
                `Posible productor duplicado: ${alta.nombre}.`
            );
        }

        ids.add(alta.id);
        matriculas.add(alta.matricula);
        nombres.add(nombre);
    }
}

/**
 * Proyecta el estado completo de la colección después
 * de ejecutar la migración, sin modificar Firestore.
 */
function proyectarProductores(
    productores: PAS[],
    plan: PlanMigracionPAS
): PAS[] {

    const cambiosPorId = new Map(
        plan.actualizaciones.map(actualizacion => [
            actualizacion.id,
            actualizacion.cambios
        ])
    );

    return [
        ...productores.map(productor => ({
            ...productor,
            ...cambiosPorId.get(productor.id)
        })),
        ...plan.altas
    ];
}

/**
 * Valida la integridad del modelo y las relaciones
 * organizativas de los productores proyectados.
 */
function validarProyeccion(productores: PAS[]): void {

    const productoresPorId = new Map(
        productores.map(productor => [productor.id, productor])
    );

    for (const productor of productores) {

        const id = productor.id;

        if (!esPASValido(productor)) {
            throw new Error(`Documento PAS inválido: ${id}.`);
        }

        const visitados = new Set<string>([id]);

        let superiorId = productor.productorSuperiorId;

        while (superiorId) {

            if (visitados.has(superiorId)) {
                throw new Error(
                    `Ciclo organizativo detectado en ${id}.`
                );
            }

            const superior = productoresPorId.get(superiorId);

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

            visitados.add(superiorId);

            superiorId = superior.productorSuperiorId;
        }
    }

    validarCodigosComerciales(productores);
}

// ============================================================
// PRESENTACIÓN DE RESULTADOS
// ============================================================

/**
 * Calcula la cantidad total de códigos comerciales
 * registrados en una colección de productores.
 */
function contarCodigos(productores: PAS[]): number {

    return productores.reduce(
        (total, productor) =>
            total + productor.companias.reduce(
                (cantidad, compania) =>
                    cantidad + compania.codigos.length,
                0
            ),
        0
    );
}

/**
 * Presenta los cambios comerciales y organizativos
 * antes de autorizar la ejecución de la migración.
 */
function mostrarPlan(
    actuales: PAS[],
    proyectados: PAS[],
    plan: PlanMigracionPAS
): void {

    console.log("\n========================================");
    console.log("PRODUCTORES A INCORPORAR");
    console.log("========================================");

    console.table(plan.altas.map(productor => ({
        nombre: productor.nombre,
        matricula: productor.matricula,
        tipoGestion: productor.tipoGestion,
        productorSuperiorId: productor.productorSuperiorId
    })));

    console.log("\n========================================");
    console.log("PRODUCTORES A ACTUALIZAR");
    console.log("========================================");

    for (const actualizacion of plan.actualizaciones) {

        const anterior = actuales.find(
            productor => productor.id === actualizacion.id
        );

        const posterior = proyectados.find(
            productor => productor.id === actualizacion.id
        );

        if (!anterior || !posterior) {
            throw new Error(
                `No se pudo mostrar la actualización ${actualizacion.id}.`
            );
        }

        console.log(`\n${anterior.nombre}`);

        console.log("ANTES:");

        console.dir({
            ejecutivaId: anterior.ejecutivaId,
            tipoGestion: anterior.tipoGestion,
            productorSuperiorId: anterior.productorSuperiorId,
            companias: anterior.companias
        }, { depth: null });

        console.log("DESPUÉS:");

        console.dir({
            ejecutivaId: posterior.ejecutivaId,
            tipoGestion: posterior.tipoGestion,
            productorSuperiorId: posterior.productorSuperiorId,
            companias: posterior.companias
        }, { depth: null });
    }

    console.log("\n========================================");
    console.log("RESUMEN DE MIGRACIÓN");
    console.log("========================================");

    console.table({
        productoresActuales: actuales.length,
        productoresProyectados: proyectados.length,
        altas: plan.altas.length,
        actualizaciones: plan.actualizaciones.length,
        codigosActuales: contarCodigos(actuales),
        codigosProyectados: contarCodigos(proyectados),
        gestionDirecta: proyectados.filter(
            pas => pas.tipoGestion === "EJECUTIVA_ASIGNADA"
        ).length,
        gestionadosPorOrganizador: proyectados.filter(
            pas => pas.tipoGestion === "GESTIONADO_POR_ORGANIZADOR"
        ).length,
        gestionadosPorAlfieri: proyectados.filter(
            pas =>
                pas.productorSuperiorId === ORGANIZADOR_ID &&
                pas.tipoGestion === "GESTIONADO_POR_ORGANIZADOR"
        ).length,
        vinculadosAAlfieri: proyectados.filter(
            pas => pas.productorSuperiorId === ORGANIZADOR_ID
        ).length
    });
}

// ============================================================
// EJECUCIÓN PRINCIPAL
// ============================================================

/**
 * Ejecuta la migración en modo simulación por defecto.
 *
 * Las escrituras requieren el argumento explícito --aplicar
 * y la aprobación de todas las validaciones previas.
 */
async function main(): Promise<void> {

    console.log("========================================");
    console.log("MIGRACIÓN ORGANIZACIÓN ALFIERI");
    console.log(APLICAR ? "MODO APLICACIÓN" : "MODO SIMULACIÓN");
    console.log("========================================");

    const firestore = FirebaseConfig.getFirestore();

    const repository = new FirestorePASRepository(firestore);

    const registros = await repository.obtenerTodosVersionados();

    const productores = registros.map(
        registro => registro.productor
    );

    if (productores.length !== TOTAL_PRODUCTORES_ESPERADO) {
        throw new Error(
            `Se esperaban ${TOTAL_PRODUCTORES_ESPERADO} productores, ` +
            `pero se encontraron ${productores.length}.`
        );
    }

    validarCodigosComerciales(productores);

    const plan = construirPlan(registros);

    validarAltas(productores, plan.altas);

    const proyectados = proyectarProductores(productores, plan);

    validarProyeccion(proyectados);

    if (
        plan.altas.length !== 3 ||
        plan.actualizaciones.length !== 5 ||
        proyectados.length !== 318 ||
        contarCodigos(proyectados) - contarCodigos(productores) !== 8
    ) {
        throw new Error(
            "La migración no coincide con las cantidades esperadas."
        );
    }

    mostrarPlan(productores, proyectados, plan);

    console.log("\nValidaciones completadas correctamente.");

    if (!APLICAR) {

        console.log("\nSimulación finalizada.");
        console.log("No se realizaron escrituras en Firestore.");

        return;
    }

    const resultado = await repository.aplicarMigracion(plan);

    console.log("\n========================================");
    console.log("MIGRACIÓN APLICADA");
    console.log("========================================");

    console.table(resultado);
}

main().catch(error => {

    console.error("\nError durante la migración:", error);

    process.exitCode = 1;
});
