
import * as dotenv from "dotenv";

dotenv.config({ path: ".env.scripts.backup" });
dotenv.config();

import * as fs from "fs";
import * as path from "path";

import { FirebaseConfig } from "../src/config/firebaseConfig";
import { FirestorePASRepository } from "../src/repositories/firestorePASRepository";
import { PAS } from "../src/models/pas";

// ============================================================
// MODELOS DE AUDITORÍA
// ============================================================

type TipoVinculacion =
    | "PRINCIPAL"
    | "SUBCODIGO"
    | "BAJO_ORGANIZADOR"
    | "RECOMENDADO";

/**
 * Código comercial informado en el relevamiento original.
 */
interface CodigoAuditoria {
    aseguradoraId: string;
    codigo: string;
}

/**
 * Representa una persona o entidad vinculada comercialmente
 * con Alcalde según la documentación disponible.
 *
 * La vinculación indicada constituye información de origen
 * y no implica una clasificación definitiva en Firestore.
 */
interface ProductorAuditoria {
    nombre: string;
    matricula: string | null;
    vinculacion: TipoVinculacion;
    filaOrigen?: number;
    codigos: CodigoAuditoria[];
}

/**
 * Representación de un registro de los catálogos
 * de productores de las aseguradoras.
 */
interface ProductorCatalogo {
    codigo: number | string;
    nombre: string;
    matricula: number | string | null;
    estado_id: number | string;
}

/**
 * Catálogo comercial utilizado para contrastar
 * códigos, nombres y matrículas.
 */
interface CatalogoAuditoria {
    aseguradoraId: string;
    productores: ProductorCatalogo[];
}

// ============================================================
// CONFIGURACIÓN
// ============================================================

const PRODUCTORES: ProductorAuditoria[] = [
    {
        nombre: "MANFREDI Y ALCALDE",
        matricula: "1292",
        vinculacion: "PRINCIPAL",
        codigos: [
            { aseguradoraId: "mercantil-andina", codigo: "86585" },
            { aseguradoraId: "rio-uruguay", codigo: "6733" },
            { aseguradoraId: "rio-uruguay", codigo: "4568" },
            { aseguradoraId: "rio-uruguay", codigo: "15547" },
            { aseguradoraId: "federacion-patronal", codigo: "26107" },
            { aseguradoraId: "rivadavia", codigo: "16715" }
        ]
    },
    {
        nombre: "DE LISIO JOSE ANTONIO",
        matricula: null,
        vinculacion: "SUBCODIGO",
        filaOrigen: 2,
        codigos: [
            { aseguradoraId: "rio-uruguay", codigo: "14977" }
        ]
    },
    {
        nombre: "MODICA DIEGO HERNAN",
        matricula: null,
        vinculacion: "SUBCODIGO",
        filaOrigen: 3,
        codigos: [
            { aseguradoraId: "rio-uruguay", codigo: "14948" }
        ]
    },
    {
        nombre: "AZZARI RODRIGUEZ PABLO MARTIN",
        matricula: null,
        vinculacion: "SUBCODIGO",
        filaOrigen: 4,
        codigos: [
            { aseguradoraId: "rio-uruguay", codigo: "14943" }
        ]
    },
    {
        nombre: "ROMINA GAITAN",
        matricula: null,
        vinculacion: "SUBCODIGO",
        filaOrigen: 5,
        codigos: [
            { aseguradoraId: "rio-uruguay", codigo: "14944" }
        ]
    },
    {
        nombre: "CUEVAS NATALIA",
        matricula: null,
        vinculacion: "SUBCODIGO",
        filaOrigen: 6,
        codigos: [
            { aseguradoraId: "rio-uruguay", codigo: "14966" }
        ]
    },
    {
        nombre: "SALVO JUAN IGNACIO",
        matricula: null,
        vinculacion: "SUBCODIGO",
        filaOrigen: 7,
        codigos: [
            { aseguradoraId: "rio-uruguay", codigo: "15078" }
        ]
    },
    {
        nombre: "BUSALMEN GUADALUPE",
        matricula: null,
        vinculacion: "SUBCODIGO",
        filaOrigen: 8,
        codigos: [
            { aseguradoraId: "rio-uruguay", codigo: "16604" }
        ]
    },
    {
        nombre: "ADRIAN ENRIQUE BLANCO",
        matricula: "81783",
        vinculacion: "BAJO_ORGANIZADOR",
        filaOrigen: 16,
        codigos: [
            { aseguradoraId: "rio-uruguay", codigo: "15342" }
        ]
    },
    {
        nombre: "CLAUDIA PETRAY",
        matricula: "82529",
        vinculacion: "RECOMENDADO",
        codigos: []
    }
];

// ============================================================
// NORMALIZACIÓN
// ============================================================

/**
 * Normaliza nombres para comparar registros independientemente
 * de tildes, puntuación y orden de nombres y apellidos.
 */
function normalizarNombre(nombre: string): string {

    return nombre
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase()
        .replace(/[^A-Z0-9\s]/g, " ")
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .sort()
        .join(" ");
}

/**
 * Normaliza códigos y matrículas conservando su representación
 * textual y diferenciando valores ausentes.
 */
function normalizarIdentificador(
    valor: number | string | null | undefined
): string | null {

    const normalizado = String(valor ?? "").trim();

    return normalizado || null;
}

/**
 * Detecta coincidencias nominales aunque uno de los registros
 * contenga nombres adicionales.
 *
 * Estas coincidencias son indicios de identidad y requieren
 * validación mediante matrícula o código comercial.
 */
function coincideNombre(
    referencia: string,
    candidato: string
): boolean {

    const palabrasReferencia =
        normalizarNombre(referencia).split(" ");

    const palabrasCandidato =
        new Set(normalizarNombre(candidato).split(" "));

    return palabrasReferencia.every(
        palabra => palabrasCandidato.has(palabra)
    );
}

// ============================================================
// CATÁLOGOS
// ============================================================

/**
 * Carga un catálogo comercial desde un archivo JSON local.
 *
 * La auditoría se interrumpe si el catálogo no presenta
 * la estructura esperada.
 */
function cargarCatalogo(aseguradoraId: string, archivo: string): CatalogoAuditoria {

    const ruta = path.resolve(__dirname, "data", archivo);

    const contenido = JSON.parse(
        fs.readFileSync(ruta, "utf8")
    );

    if (!Array.isArray(contenido)) {

        throw new Error(`Formato inválido del catálogo ${archivo}.`);
    }

    return {
        aseguradoraId,
        productores: contenido as ProductorCatalogo[]
    };
}

/**
 * Busca registros de catálogo mediante nombre, matrícula
 * o código comercial informado en el relevamiento.
 */
function buscarEnCatalogo(buscado: ProductorAuditoria, catalogo: CatalogoAuditoria): ProductorCatalogo[] {

    const codigosEsperados = buscado.codigos
        .filter(
            codigo =>
                codigo.aseguradoraId ===
                catalogo.aseguradoraId
        )
        .map(codigo => codigo.codigo);

    return catalogo.productores.filter(productor => {

        const codigo = normalizarIdentificador(productor.codigo);

        const matricula = normalizarIdentificador(productor.matricula);

        return (
            coincideNombre(buscado.nombre,productor.nombre ?? "") ||
            (buscado.matricula !== null && matricula === buscado.matricula) ||
            (codigo !== null && codigosEsperados.includes(codigo))
        );
    });
}

/**
 * Presenta las coincidencias encontradas en un catálogo
 * e identifica el criterio que originó cada resultado.
 */
function mostrarCatalogo(buscado: ProductorAuditoria,catalogo: CatalogoAuditoria, coincidencias: ProductorCatalogo[]
): void {

    console.log(`\nCATÁLOGO: ${catalogo.aseguradoraId}`);

    console.table(
        coincidencias.map(productor => {

            const codigo = normalizarIdentificador(
                productor.codigo
            );

            const matricula = normalizarIdentificador(
                productor.matricula
            );

            return {
                codigo,
                nombre: productor.nombre,
                matricula,
                estadoId: productor.estado_id,
                coincideNombre: coincideNombre(
                    buscado.nombre,
                    productor.nombre ?? ""
                ),
                coincideMatricula:
                    buscado.matricula !== null &&
                    matricula === buscado.matricula,
                coincideCodigo: buscado.codigos.some(
                    esperado =>
                        esperado.aseguradoraId ===
                            catalogo.aseguradoraId &&
                        esperado.codigo === codigo
                )
            };
        })
    );
}

// ============================================================
// FIRESTORE
// ============================================================

/**
 * Verifica si un PAS posee un determinado código comercial,
 * independientemente del estado de su vinculación.
 */
function poseeCodigo(
    productor: PAS,
    codigo: CodigoAuditoria
): boolean {

    return productor.companias.some(compania =>

        compania.aseguradoraId === codigo.aseguradoraId &&

        compania.codigos.some(
            registrado =>
                registrado.trim() === codigo.codigo
        )
    );
}

/**
 * Busca posibles documentos PAS mediante los datos del Excel
 * y las matrículas adicionales identificadas en los catálogos.
 *
 * Las coincidencias no se consideran automáticamente
 * equivalencias de identidad.
 */
function buscarEnFirestore(
    buscado: ProductorAuditoria,
    productores: PAS[],
    matriculasCatalogo: Set<string>
): PAS[] {

    return productores.filter(productor =>

        coincideNombre(
            buscado.nombre,
            productor.nombre
        ) ||

        (
            buscado.matricula !== null &&
            productor.matricula === buscado.matricula
        ) ||

        (
            productor.matricula !== null &&
            matriculasCatalogo.has(productor.matricula)
        ) ||

        buscado.codigos.some(
            codigo => poseeCodigo(productor, codigo)
        )
    );
}

/**
 * Presenta exclusivamente información de identidad,
 * gestión comercial y vinculaciones con aseguradoras.
 *
 * Se excluyen los datos personales de contacto y
 * cualquier información de acceso a las compañías.
 */
function mostrarProductores(
    productores: PAS[]
): void {

    console.dir(
        productores.map(productor => ({
            id: productor.id,
            nombre: productor.nombre,
            matricula: productor.matricula,
            estado: productor.estado,
            clasificacion: productor.clasificacion,
            vinculo: productor.vinculo,
            ejecutivaId: productor.ejecutivaId,
            tipoGestion: productor.tipoGestion,
            productorSuperiorId:
                productor.productorSuperiorId,
            companias: productor.companias,
            particularidades: productor.particularidades
        })),
        { depth: null }
    );
}

/**
 * Identifica todos los titulares registrados de cada código
 * comercial para detectar vinculaciones previas o duplicadas.
 */
function auditarTitularidad(
    buscado: ProductorAuditoria,
    productores: PAS[]
): void {

    for (const codigo of buscado.codigos) {

        const titulares = productores.filter(
            productor => poseeCodigo(productor, codigo)
        );

        console.log(
            `\nTITULARIDAD: ${codigo.aseguradoraId} - ` +
            codigo.codigo
        );

        console.table(
            titulares.flatMap(productor =>

                productor.companias
                    .filter(compania =>
                        compania.aseguradoraId ===
                            codigo.aseguradoraId &&

                        compania.codigos.some(
                            registrado =>
                                registrado.trim() ===
                                codigo.codigo
                        )
                    )
                    .map(compania => ({
                        id: productor.id,
                        nombre: productor.nombre,
                        matricula: productor.matricula,
                        estadoPAS: productor.estado,
                        estadoCodigo: compania.estado,
                        ejecutivaId: productor.ejecutivaId,
                        superiorId:
                            productor.productorSuperiorId
                    }))
            )
        );
    }
}

// ============================================================
// AUDITORÍA INDIVIDUAL
// ============================================================

/**
 * Contrasta un registro del relevamiento con los catálogos
 * comerciales y los documentos PAS existentes.
 *
 * Las matrículas descubiertas en los catálogos se utilizan
 * únicamente como criterios adicionales de búsqueda.
 */
function auditarProductor(
    buscado: ProductorAuditoria,
    productores: PAS[],
    catalogos: CatalogoAuditoria[]
): void {

    console.log("\n========================================");
    console.log("PRODUCTOR:", buscado.nombre);
    console.log("VINCULACIÓN:", buscado.vinculacion);
    console.log("MATRÍCULA EXCEL:", buscado.matricula);
    console.log("FILA EXCEL:", buscado.filaOrigen ?? "-");
    console.log("========================================");

    const matriculasCatalogo = new Set<string>();

    for (const catalogo of catalogos) {

        const coincidencias = buscarEnCatalogo(
            buscado,
            catalogo
        );

        mostrarCatalogo(
            buscado,
            catalogo,
            coincidencias
        );

        for (const coincidencia of coincidencias) {

            const matricula = normalizarIdentificador(
                coincidencia.matricula
            );

            if (matricula !== null) {
                matriculasCatalogo.add(matricula);
            }
        }
    }

    console.log(
        "\nMatrículas encontradas en catálogos:",
        [...matriculasCatalogo]
    );

    const coincidenciasFirestore = buscarEnFirestore(
        buscado,
        productores,
        matriculasCatalogo
    );

    console.log("\nCOINCIDENCIAS EN FIRESTORE:");

    mostrarProductores(coincidenciasFirestore);

    auditarTitularidad(buscado, productores);
}

// ============================================================
// AUDITORÍA ORGANIZATIVA
// ============================================================

/**
 * Identifica relaciones jerárquicas y comerciales ya
 * registradas con Alcalde.
 *
 * Permite detectar productores que no figuren expresamente
 * en la hoja de subcódigos del Excel.
 */
function auditarRelacionesExistentes(
    productores: PAS[]
): void {

    const principales = productores.filter(
        productor => productor.matricula === "1292"
    );

    const idsPrincipales = new Set(
        principales.map(productor => productor.id)
    );

    const vinculados = productores.filter(productor =>

        normalizarNombre(
            productor.vinculo ?? ""
        ).includes("ALCALDE") ||

        (
            productor.productorSuperiorId != null &&
            idsPrincipales.has(
                productor.productorSuperiorId
            )
        )
    );

    console.log("\n========================================");
    console.log("RELACIONES EXISTENTES CON ALCALDE");
    console.log("========================================");

    console.table(
        vinculados.map(productor => ({
            id: productor.id,
            nombre: productor.nombre,
            matricula: productor.matricula,
            vinculo: productor.vinculo,
            ejecutivaId: productor.ejecutivaId,
            tipoGestion: productor.tipoGestion,
            superiorId: productor.productorSuperiorId
        }))
    );
}

// ============================================================
// EJECUCIÓN PRINCIPAL
// ============================================================

/**
 * Ejecuta la auditoría comercial y organizativa de Alcalde.
 *
 * El procedimiento consulta Firestore y archivos JSON locales.
 * No realiza altas, actualizaciones ni eliminaciones.
 */
async function main(): Promise<void> {

    const firestore = FirebaseConfig.getFirestore();

    const repository = new FirestorePASRepository(
        firestore
    );

    const productores = await repository.obtenerTodos();

    const catalogos: CatalogoAuditoria[] = [
        cargarCatalogo(
            "mercantil-andina",
            "productoresMA.json"
        ),
        cargarCatalogo(
            "rio-uruguay",
            "productoresRus-matricula.json"
        )
    ];

    console.log("========================================");
    console.log("AUDITORÍA ORGANIZACIÓN ALCALDE");
    console.log("MODO SOLO LECTURA");
    console.log("========================================");

    console.log("Total PAS:", productores.length);

    for (const catalogo of catalogos) {

        console.log(
            `Catálogo ${catalogo.aseguradoraId}:`,
            catalogo.productores.length
        );
    }

    for (const buscado of PRODUCTORES) {

        auditarProductor(
            buscado,
            productores,
            catalogos
        );
    }

    auditarRelacionesExistentes(productores);

    console.log("\n========================================");
    console.log("AUDITORÍA FINALIZADA");
    console.log("========================================");
    console.log("No se realizaron escrituras en Firestore.");
}

main().catch(error => {

    console.error("Error durante la auditoría:", error);

    process.exitCode = 1;
});
